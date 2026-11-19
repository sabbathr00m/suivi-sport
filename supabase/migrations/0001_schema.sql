-- Schéma de l'app de suivi musculation & alimentation (spec §8).
-- Mono-utilisateur, mais chaque ligne porte user_id : la RLS (0002) s'appuie dessus.
-- Unités : kilogrammes et centimètres. Jours ISO : 1 = lundi … 7 = dimanche.

create type public.session_status as enum ('done', 'partial', 'skipped');
create type public.proposal_status as enum ('pending', 'accepted', 'rejected');

-- Profil : une ligne par utilisateur.
create table public.profile (
  user_id uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  height_cm numeric(5, 1) check (height_cm > 0),
  protein_target_g integer not null default 120 check (protein_target_g > 0),
  weekly_loss_target_kg numeric(3, 2) check (weekly_loss_target_kg >= 0),
  -- Repas récurrents modifiables : [{ "label": "Skyr", "grams": 20 }, …]
  quick_meals jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Catalogue d'exercices.
create table public.exercises (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  slug text not null,
  name text not null,
  muscle_group text not null,
  equipment text not null,
  -- Slugs des exercices de remplacement.
  alternative_slugs text[] not null default '{}',
  created_at timestamptz not null default now(),
  unique (user_id, slug)
);

-- Propositions d'ajustement (créée avant program_versions, qui la référence).
create table public.proposals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  proposed_on date not null default current_date,
  type text not null,
  content jsonb not null,
  reasoning text not null,
  status public.proposal_status not null default 'pending',
  decided_at timestamptz,
  created_at timestamptz not null default now()
);
create index proposals_user_status_idx on public.proposals (user_id, status);

-- Le programme est versionné : chaque proposition acceptée crée une version.
create table public.program_versions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  version integer not null check (version > 0),
  is_active boolean not null default false,
  source_proposal_id uuid references public.proposals (id) on delete set null,
  note text,
  created_at timestamptz not null default now(),
  unique (user_id, version)
);
-- Une seule version active par utilisateur.
create unique index program_versions_one_active_idx
  on public.program_versions (user_id) where is_active;
create index program_versions_source_proposal_idx
  on public.program_versions (source_proposal_id);

create table public.program_days (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  program_version_id uuid not null references public.program_versions (id) on delete cascade,
  weekday smallint not null check (weekday between 1 and 7),
  name text not null,
  unique (program_version_id, weekday)
);
create index program_days_user_idx on public.program_days (user_id);

create table public.program_exercises (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  program_day_id uuid not null references public.program_days (id) on delete cascade,
  exercise_id uuid not null references public.exercises (id) on delete restrict,
  position integer not null check (position > 0),
  target_sets integer not null check (target_sets > 0),
  target_reps_min integer not null check (target_reps_min > 0),
  target_reps_max integer not null,
  check (target_reps_max >= target_reps_min),
  unique (program_day_id, position)
);
create index program_exercises_user_idx on public.program_exercises (user_id);
create index program_exercises_exercise_idx on public.program_exercises (exercise_id);

-- Séances. program_day_id nul = séance hors programme (exclue de l'assiduité).
create table public.sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  session_date date not null,
  program_day_id uuid references public.program_days (id) on delete set null,
  status public.session_status not null default 'partial',
  skip_reason text,
  created_at timestamptz not null default now()
);
create index sessions_user_date_idx on public.sessions (user_id, session_date);
create index sessions_program_day_idx on public.sessions (program_day_id);

create table public.session_sets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  session_id uuid not null references public.sessions (id) on delete cascade,
  exercise_id uuid not null references public.exercises (id) on delete restrict,
  set_number integer not null check (set_number > 0),
  load_kg numeric(6, 2) not null check (load_kg > 0),
  reps integer not null check (reps > 0),
  performed_at timestamptz not null default now(),
  unique (session_id, exercise_id, set_number)
);
create index session_sets_user_exercise_idx
  on public.session_sets (user_id, exercise_id, performed_at desc);
create index session_sets_exercise_idx on public.session_sets (exercise_id);

-- Alimentation : protéines uniquement.
create table public.nutrition_days (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  day date not null,
  -- Saisies du jour : [{ "label": "Skyr", "grams": 20 }, …]
  entries jsonb not null default '[]'::jsonb,
  protein_g numeric(6, 1) not null default 0 check (protein_g >= 0),
  target_met boolean not null default false,
  deviation_declared boolean not null default false,
  created_at timestamptz not null default now(),
  unique (user_id, day)
);

-- Mensurations : poids et tour de taille obligatoires, le reste optionnel.
create table public.measurements (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  measured_on date not null,
  weight_kg numeric(5, 2) not null check (weight_kg > 0),
  waist_cm numeric(5, 1) not null check (waist_cm > 0),
  arm_cm numeric(5, 1) check (arm_cm > 0),
  thigh_cm numeric(5, 1) check (thigh_cm > 0),
  chest_cm numeric(5, 1) check (chest_cm > 0),
  created_at timestamptz not null default now(),
  unique (user_id, measured_on)
);

create table public.chat_messages (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  role text not null check (role in ('user', 'assistant')),
  content text not null,
  proposal_id uuid references public.proposals (id) on delete set null,
  created_at timestamptz not null default now()
);
create index chat_messages_user_created_idx on public.chat_messages (user_id, created_at);
create index chat_messages_proposal_idx on public.chat_messages (proposal_id);
