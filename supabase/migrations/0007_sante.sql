-- Raccord Apple Santé (docs/superpowers/specs/2026-11-29-raccord-apple-sante-design.md). Ajouts seulement.
-- Les tables santé sont alimentées par la fonction Vercel (clé de service) : les utilisateurs
-- authentifiés ne peuvent que les lire, d'où l'absence de policy d'écriture.

-- Mesures quotidiennes : une valeur par jour et par grandeur, la liste blanche est dans le check.
create table public.health_daily (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  day date not null,
  metric text not null check (metric in (
    'steps', 'resting_hr', 'hrv', 'vo2max', 'distance_km',
    'flights', 'exercise_min', 'stand_hours', 'hr_recovery'
  )),
  value numeric(10, 2) not null check (value >= 0),
  updated_at timestamptz not null default now(),
  primary key (user_id, day, metric)
);

-- Sommeil : une ligne par nuit, rattachée au jour du réveil.
create table public.health_sleep (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  night date not null,
  asleep_h numeric(4, 2) not null check (asleep_h between 0 and 24),
  deep_h numeric(4, 2) check (deep_h between 0 and 24),
  core_h numeric(4, 2) check (core_h between 0 and 24),
  rem_h numeric(4, 2) check (rem_h between 0 and 24),
  awake_h numeric(4, 2) check (awake_h between 0 and 24),
  in_bed_h numeric(4, 2) check (in_bed_h between 0 and 24),
  sleep_start timestamptz,
  sleep_end timestamptz,
  updated_at timestamptz not null default now(),
  primary key (user_id, night)
);

-- Séances d'entraînement vues par Apple Santé, dédoublonnées par identifiant externe.
-- Aucune colonne d'énergie : elle n'est pas conservée.
create table public.health_workouts (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  external_id text not null,
  kind text not null,
  started_at timestamptz not null,
  ended_at timestamptz not null,
  duration_s integer not null check (duration_s >= 0),
  avg_hr numeric(5, 1) check (avg_hr >= 0),
  max_hr numeric(5, 1) check (max_hr >= 0),
  distance_km numeric(8, 2) check (distance_km >= 0),
  updated_at timestamptz not null default now(),
  primary key (user_id, external_id),
  check (ended_at >= started_at)
);
create index health_workouts_started_idx on public.health_workouts (user_id, started_at);

-- Journal des envois reçus : ce qui a été enregistré et ce qui a été écarté.
create table public.health_syncs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  received_at timestamptz not null default now(),
  automation text,
  days integer not null default 0 check (days >= 0),
  nights integer not null default 0 check (nights >= 0),
  workouts integer not null default 0 check (workouts >= 0),
  ignored text[] not null default '{}'
);
create index health_syncs_received_idx on public.health_syncs (user_id, received_at desc);

-- Lecture seule pour le propriétaire ; les écritures passent par la clé de service.
alter table public.health_daily enable row level security;
alter table public.health_sleep enable row level security;
alter table public.health_workouts enable row level security;
alter table public.health_syncs enable row level security;

create policy "health_daily_select_owner" on public.health_daily
  for select to authenticated
  using ((select auth.uid()) = user_id);
create policy "health_sleep_select_owner" on public.health_sleep
  for select to authenticated
  using ((select auth.uid()) = user_id);
create policy "health_workouts_select_owner" on public.health_workouts
  for select to authenticated
  using ((select auth.uid()) = user_id);
create policy "health_syncs_select_owner" on public.health_syncs
  for select to authenticated
  using ((select auth.uid()) = user_id);

-- Le commentaire du bilan sur les données de santé.
alter table public.weekly_reviews add column commentary jsonb not null default '[]'::jsonb;
