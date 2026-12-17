-- Programme à la maison (docs/superpowers/specs/2026-12-17-programme-maison-design.md, §5.7).
-- Ajouts seulement : l'app d'avant (96fed50) ignore les nouvelles colonnes et continue de
-- fonctionner sur une base migrée.
-- Cette première partie prépare le schéma ; les données du programme maison viennent à la fin.

-- ---------------------------------------------------------------------------
-- Profil : l'haltère réglable et le matériel disponible
-- ---------------------------------------------------------------------------

-- Charges possibles de l'haltère unique (matériel « Haltère »). Vide = inconnues : l'app garde
-- le pas de 2,5 kg. Une liste à une dimension, chaque charge renseignée et positive ; l'ordre
-- n'est pas imposé, l'app trie. coalesce : « 0 < all » vaut null dès qu'une charge est nulle.
alter table public.profile
  add column dumbbell_loads numeric(5, 2)[] not null default '{}'
    check (
      coalesce(array_ndims(dumbbell_loads), 1) = 1
      and coalesce(0 < all (dumbbell_loads), false)
    ),
  add column available_equipment text[];

comment on column public.profile.dumbbell_loads is
  'Charges possibles de l''haltère réglable (matériel « Haltère »), en kg, chacune > 0 ; vide = inconnues, l''app garde le pas de 2,5 kg.';
comment on column public.profile.available_equipment is
  'Matériel disponible, par exemple {Haltère,"Poids du corps"} : les remplaçants proposés n''en sortent pas. Nul = tout le matériel.';

-- ---------------------------------------------------------------------------
-- Jours du programme : échauffement et retour au calme
-- ---------------------------------------------------------------------------

-- Forme : { "minutes": 5, "steps": [{ "label": "Jumping jacks", "dose": "1 min", "guide": null }] }.
-- La base vérifie l'enveloppe (objet, « steps » tableau non vide, « minutes » entier positif) ;
-- l'app valide chaque étape à la lecture et ignore celles qui sont mal formées.
-- Le case fixe l'ordre d'évaluation : jsonb_array_length et le cast en numeric ne voient que
-- des valeurs du bon type, et une valeur mal formée est refusée par la contrainte, pas par une
-- erreur de conversion.
alter table public.program_days
  add column warmup jsonb
    check (
      case
        when warmup is null then true
        when jsonb_typeof(warmup) <> 'object' then false
        when jsonb_typeof(warmup -> 'steps') is distinct from 'array' then false
        when jsonb_typeof(warmup -> 'minutes') is distinct from 'number' then false
        else jsonb_array_length(warmup -> 'steps') > 0
          and (warmup ->> 'minutes')::numeric > 0
          and (warmup ->> 'minutes')::numeric = trunc((warmup ->> 'minutes')::numeric)
      end
    ),
  add column cooldown jsonb
    check (
      case
        when cooldown is null then true
        when jsonb_typeof(cooldown) <> 'object' then false
        when jsonb_typeof(cooldown -> 'steps') is distinct from 'array' then false
        when jsonb_typeof(cooldown -> 'minutes') is distinct from 'number' then false
        else jsonb_array_length(cooldown -> 'steps') > 0
          and (cooldown ->> 'minutes')::numeric > 0
          and (cooldown ->> 'minutes')::numeric = trunc((cooldown ->> 'minutes')::numeric)
      end
    );

comment on column public.program_days.warmup is
  'Échauffement du jour : { "minutes", "steps": [{ "label", "dose", "guide" }] } ; nul = rien à afficher. Copié dans chaque nouvelle version du programme.';
comment on column public.program_days.cooldown is
  'Retour au calme du jour, même forme que warmup ; nul = rien à afficher. Copié dans chaque nouvelle version du programme.';

-- ---------------------------------------------------------------------------
-- accept_proposal
-- ---------------------------------------------------------------------------

-- Remplace la fonction de 0006 à l'identique, sauf deux points :
-- - la copie des jours emporte l'échauffement et le retour au calme ;
-- - une proposition « volume » change le haut de la fourchette, et le bas le suit en gardant
--   l'écart (8-12 vers 15 donne 11-15), sans descendre sous 1. Sans fourchette (version 1),
--   rien ne change : le bas et le haut prennent la valeur proposée.
create or replace function public.accept_proposal(p_proposal_id uuid)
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
  -- Une proposition vaut une semaine (PROPOSAL_VALIDITY_DAYS, src/lib/domain/proposals.ts) :
  -- au-delà, ses chiffres sont périmés.
  if v_today - v_proposal.proposed_on >= 7 then
    raise exception 'Cette proposition a expiré : le prochain bilan repartira de données à jour.';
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

  -- L'échauffement et le retour au calme suivent le jour dans la nouvelle version.
  insert into public.program_days (user_id, program_version_id, weekday, name, warmup, cooldown)
    select user_id, v_new_version, weekday, name, warmup, cooldown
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
    -- Le haut de la fourchette prend la valeur proposée ; le bas garde l'écart, sans descendre
    -- sous 1. Dans un update, les expressions lisent la ligne d'avant : l'écart est l'ancien.
    update public.program_exercises pe
      set target_sets = (v_change ->> 'sets')::integer,
          target_reps_min = greatest(
            1, (v_change ->> 'reps')::integer - (pe.target_reps_max - pe.target_reps_min)
          ),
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

-- Mêmes droits qu'en 0005 (create or replace les garde ; redits ici pour qu'ils se lisent).
revoke all on function public.accept_proposal(uuid) from public, anon;
grant execute on function public.accept_proposal(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Données du programme maison (version 2)
-- ---------------------------------------------------------------------------

-- À COMPLÉTER (tâche 10 du plan) : le bloc de données du programme maison, version 2, s'ajoute
-- ici, une fois le matériel confirmé par Brayan. D'ici là, cette migration ne change aucune
-- donnée existante.
