-- RLS sur les onze tables : chaque ligne n’est visible et modifiable que par son propriétaire.
-- Aucune policy pour le rôle anon : sans authentification, rien n’est accessible.

alter table public.profile enable row level security;
create policy "profile_owner" on public.profile
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

alter table public.exercises enable row level security;
create policy "exercises_owner" on public.exercises
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

alter table public.program_versions enable row level security;
create policy "program_versions_owner" on public.program_versions
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

alter table public.program_days enable row level security;
create policy "program_days_owner" on public.program_days
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

alter table public.program_exercises enable row level security;
create policy "program_exercises_owner" on public.program_exercises
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

alter table public.sessions enable row level security;
create policy "sessions_owner" on public.sessions
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

alter table public.session_sets enable row level security;
create policy "session_sets_owner" on public.session_sets
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

alter table public.nutrition_days enable row level security;
create policy "nutrition_days_owner" on public.nutrition_days
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

alter table public.measurements enable row level security;
create policy "measurements_owner" on public.measurements
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

alter table public.proposals enable row level security;
create policy "proposals_owner" on public.proposals
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

alter table public.chat_messages enable row level security;
create policy "chat_messages_owner" on public.chat_messages
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
