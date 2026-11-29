-- Versionnement du programme (plan IA, tâche 5). Accepter une proposition crée une nouvelle
-- version du programme ; l'ancienne reste intacte et consultable. Ajouts seulement.

-- Charge de départ fixée par une proposition « charge » acceptée. Elle vaut pour la première
-- séance de la nouvelle version ; la règle de progression reprend la main ensuite.
alter table public.program_exercises
  add column target_load_kg numeric(6, 2) check (target_load_kg > 0);

comment on column public.program_exercises.target_load_kg is
  'Charge de départ fixée par une proposition acceptée ; ne passe pas d''une version à la suivante.';

-- Accepte une proposition en attente, d'un bloc : tout réussit ou rien ne change.
-- SECURITY INVOKER : la RLS de l'appelant s'applique à chaque lecture et écriture.
-- Les garde-fous de la spec (§10) sont revérifiés ici : la proposition a pu attendre.
-- Renvoie l'id de la nouvelle version, ou null pour une cible de protéines (le profil change,
-- pas le programme).
create function public.accept_proposal(p_proposal_id uuid)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $fn$
declare
  v_proposal public.proposals%rowtype;
  v_active public.program_versions%rowtype;
  v_today date := (now() at time zone 'Europe/Paris')::date;
  v_target text;
  v_change jsonb;
  v_exercise_id uuid;
  v_replacement_id uuid;
  v_first_session date;
  v_new_version uuid;
  v_updated integer;
begin
  select * into v_proposal from public.proposals where id = p_proposal_id for update;
  if not found then
    raise exception 'Proposition introuvable.';
  end if;
  if v_proposal.status <> 'pending' then
    raise exception 'Cette proposition a déjà été décidée.';
  end if;

  v_target := v_proposal.content ->> 'target';
  v_change := v_proposal.content -> 'change';

  if v_proposal.type = 'protein_target' then
    -- Plancher fixé par Brayan (même valeur que PROTEIN_FLOOR_G, api/_lib/guards.ts).
    if (v_change ->> 'grams')::integer < 100 then
      raise exception 'La cible de protéines ne descend pas sous 100 g par jour.';
    end if;
    update public.profile
      set protein_target_g = (v_change ->> 'grams')::integer, updated_at = now()
      where user_id = v_proposal.user_id;
    update public.proposals set status = 'accepted', decided_at = now() where id = p_proposal_id;
    return null;
  end if;

  select * into v_active
    from public.program_versions
    where user_id = v_proposal.user_id and is_active
    for update;
  if not found then
    raise exception 'Aucun programme actif.';
  end if;

  -- §10 : le programme ne change pas plus d'une fois toutes les deux semaines (jours de Paris).
  if v_today - (v_active.created_at at time zone 'Europe/Paris')::date < 14 then
    raise exception 'Le programme a changé il y a moins de deux semaines : cette proposition attendra.';
  end if;

  -- §10 : pas de refonte des exercices pendant les premiers mois (90 jours).
  if v_proposal.type = 'exercise_swap' then
    select min(session_date) into v_first_session
      from public.sessions
      where user_id = v_proposal.user_id and program_day_id is not null;
    if v_first_session is null or v_today - v_first_session < 90 then
      raise exception 'Pas de remplacement d''exercice pendant les trois premiers mois.';
    end if;
  end if;

  select id into v_exercise_id
    from public.exercises
    where user_id = v_proposal.user_id and slug = v_target;
  if not found then
    raise exception 'Exercice inconnu : %.', v_target;
  end if;

  insert into public.program_versions (user_id, version, is_active, source_proposal_id, note)
    values (v_proposal.user_id, v_active.version + 1, false, p_proposal_id, v_proposal.reasoning)
    returning id into v_new_version;

  insert into public.program_days (user_id, program_version_id, weekday, name)
    select user_id, v_new_version, weekday, name
    from public.program_days
    where program_version_id = v_active.id;

  -- Copie des exercices, rattachés aux nouveaux jours par le jour de la semaine. Une charge
  -- fixée par une proposition précédente ne suit pas : la progression a repris la main.
  insert into public.program_exercises
    (user_id, program_day_id, exercise_id, position, target_sets, target_reps_min, target_reps_max, note)
    select pe.user_id, new_day.id, pe.exercise_id, pe.position, pe.target_sets,
           pe.target_reps_min, pe.target_reps_max, pe.note
    from public.program_exercises pe
    join public.program_days old_day on old_day.id = pe.program_day_id
    join public.program_days new_day
      on new_day.program_version_id = v_new_version and new_day.weekday = old_day.weekday
    where old_day.program_version_id = v_active.id;

  if v_proposal.type = 'load' then
    update public.program_exercises pe
      set target_load_kg = (v_change ->> 'loadKg')::numeric
      from public.program_days d
      where d.id = pe.program_day_id and d.program_version_id = v_new_version
        and pe.exercise_id = v_exercise_id;
  elsif v_proposal.type = 'volume' then
    update public.program_exercises pe
      set target_sets = (v_change ->> 'sets')::integer,
          target_reps_min = (v_change ->> 'reps')::integer,
          target_reps_max = (v_change ->> 'reps')::integer
      from public.program_days d
      where d.id = pe.program_day_id and d.program_version_id = v_new_version
        and pe.exercise_id = v_exercise_id;
  elsif v_proposal.type = 'exercise_swap' then
    select id into v_replacement_id
      from public.exercises
      where user_id = v_proposal.user_id and slug = v_change ->> 'replacementSlug';
    if not found then
      raise exception 'Exercice de remplacement inconnu.';
    end if;
    update public.program_exercises pe
      set exercise_id = v_replacement_id
      from public.program_days d
      where d.id = pe.program_day_id and d.program_version_id = v_new_version
        and pe.exercise_id = v_exercise_id;
  else
    raise exception 'Sorte de proposition inconnue : %.', v_proposal.type;
  end if;

  get diagnostics v_updated = row_count;
  if v_updated = 0 then
    raise exception 'Cet exercice ne fait pas partie du programme actif.';
  end if;

  -- Une seule version active (index unique partiel) : l'ancienne d'abord.
  update public.program_versions set is_active = false where id = v_active.id;
  update public.program_versions set is_active = true where id = v_new_version;
  update public.proposals set status = 'accepted', decided_at = now() where id = p_proposal_id;

  return v_new_version;
end;
$fn$;

revoke all on function public.accept_proposal(uuid) from public, anon;
grant execute on function public.accept_proposal(uuid) to authenticated;
