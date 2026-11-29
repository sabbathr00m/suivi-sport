-- Bilan hebdomadaire (plan IA, tâche 4) : un bilan par semaine au plus, et le journal de ce
-- que le code a écarté. Ajouts seulement : rien de ce qui existe ne change de sens.

create table public.weekly_reviews (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  -- Lundi de la semaine où le bilan a été établi : un seul bilan, donc un seul appel au
  -- modèle, par semaine.
  week_of date not null check (extract(isodow from week_of) = 1),
  created_at timestamptz not null default now(),
  -- Ce que le modèle a reçu : les signaux calculés et les chiffres de la période, jamais
  -- la base brute.
  signals jsonb not null default '[]'::jsonb,
  summary jsonb not null default '{}'::jsonb,
  -- Propositions écartées par le schéma ou par les garde-fous, avec leur motif : c'est ce
  -- qui permettra d'ajuster les prompts.
  discarded jsonb not null default '[]'::jsonb,
  model text,
  input_tokens integer check (input_tokens >= 0),
  output_tokens integer check (output_tokens >= 0),
  unique (user_id, week_of)
);

alter table public.weekly_reviews enable row level security;
create policy "weekly_reviews_owner" on public.weekly_reviews
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

-- Chaque proposition se rattache au bilan qui l'a produite.
alter table public.proposals
  add column review_id uuid references public.weekly_reviews (id) on delete set null;
create index proposals_review_idx on public.proposals (review_id);

-- Les seules sortes de propositions que le code sait vérifier puis appliquer.
alter table public.proposals
  add constraint proposals_type_check
  check (type in ('load', 'volume', 'protein_target', 'exercise_swap'));
