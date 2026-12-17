-- Programme à la maison (docs/superpowers/specs/2026-12-17-programme-maison-design.md, §5.7).
-- Ajouts seulement : l'app d'avant (96fed50) ignore les nouvelles colonnes et continue de
-- fonctionner sur une base migrée ; elle lit la version maison du programme sans erreur.
-- La première partie prépare le schéma ; les données du programme maison viennent à la fin.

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

-- Forme : { "minutes": 5, "steps": [{ "label": "Marche sur place", "dose": "1 min", "guide": null }] }.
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
    -- Un remplaçant déjà au programme y serait deux fois (même garde que l'API, swapCandidates).
    if exists (
      select 1
        from public.program_exercises pe
        join public.program_days d on d.id = pe.program_day_id
        where d.program_version_id = v_active.id and pe.exercise_id = v_replacement_id
    ) then
      raise exception 'Ce remplaçant fait déjà partie du programme.';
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

-- Annexe de la conception (programme proposé le 17/12). L'haltère de Brayan (réponse du 17/12) :
-- une barre d'environ 1 kg, deux disques de 2 kg et quatre de 1 kg, chargés de la même façon des
-- deux côtés, soit 1, 3, 5, 7 ou 9 kg. Rien d'autre (confirmé le 17/12 au soir) : ni banc, ni barre
-- de traction, ni élastiques.
--
-- Pour chaque utilisateur qui a un programme actif et pas encore de version « Programme maison » :
-- les exercices maison entrent au catalogue, la version suivante du programme (4 jours, avec
-- échauffement et retour au calme) remplace l'active, qui reste intacte et consultable, et le profil
-- dit le matériel disponible. Rejouer ce bloc ne change rien.
do $data$
declare
  u record;
  v_version integer;
  v_version_id uuid;
  v_count integer;
  -- Échauffements (5 min) et retours au calme : étapes { label, dose, guide }, guide = clé d'une
  -- fiche du mouvement (src/lib/domain/guides.ts) ou null. Aucun saut : les articulations d'abord
  -- (demande du 17/12 au soir).
  v_warmup_lower jsonb := $json${
    "minutes": 5,
    "steps": [
      { "label": "Marche sur place, genoux hauts", "dose": "1 min", "guide": null },
      { "label": "Cercles de hanches", "dose": "10 par sens", "guide": "cercles-hanches" },
      { "label": "Squats à vide, lents", "dose": "10 répétitions", "guide": "squat-poids-du-corps" },
      { "label": "Fentes avec rotation du buste", "dose": "5 par côté", "guide": "fente-rotation" },
      { "label": "Ponts fessiers", "dose": "10 répétitions", "guide": "pont-fessier" },
      { "label": "Série d’approche", "dose": "10 répétitions du premier exercice, par côté s’il se fait d’un côté, à environ la moitié de la charge", "guide": null }
    ]
  }$json$;
  v_warmup_upper_a jsonb := $json${
    "minutes": 5,
    "steps": [
      { "label": "Marche sur place, genoux hauts", "dose": "1 min", "guide": null },
      { "label": "Cercles de bras", "dose": "10 par sens", "guide": "cercles-bras" },
      { "label": "Dos rond, dos creux à quatre pattes", "dose": "8 répétitions", "guide": "chat-vache" },
      { "label": "Pompes, mains sur une chaise", "dose": "10 répétitions", "guide": "pompes-inclinees" },
      { "label": "Ouvertures de la poitrine, bras tendus", "dose": "10 répétitions", "guide": "ouverture-poitrine" }
    ]
  }$json$;
  v_warmup_upper_b jsonb;
  v_cooldown_lower jsonb := $json${
    "minutes": 5,
    "steps": [
      { "label": "Quadriceps, pied arrière sur le canapé", "dose": "30 s par jambe", "guide": "etirement-quadriceps" },
      { "label": "Arrière des cuisses, assis", "dose": "30 s par jambe", "guide": "etirement-ischios" },
      { "label": "Avant de la hanche, un genou au sol", "dose": "30 s par côté", "guide": "etirement-flechisseurs" },
      { "label": "Fessier, allongé", "dose": "30 s par côté", "guide": "etirement-fessier" },
      { "label": "Mollet contre un mur", "dose": "30 s par jambe", "guide": "etirement-mollet" }
    ]
  }$json$;
  v_cooldown_upper jsonb := $json${
    "minutes": 4,
    "steps": [
      { "label": "Pectoraux, avec un manche à balai", "dose": "30 s", "guide": "etirement-pectoraux" },
      { "label": "Position de l’enfant", "dose": "30 s", "guide": "posture-enfant" },
      { "label": "Triceps, coude derrière la tête", "dose": "30 s par bras", "guide": "etirement-triceps" },
      { "label": "Épaule, bras croisé devant la poitrine", "dose": "30 s par bras", "guide": "etirement-epaule" }
    ]
  }$json$;
begin
  -- Le haut du corps B commence par un exercice chargé : il garde la série d'approche du bas du
  -- corps. Le haut du corps A commence par des pompes, que les pompes inclinées préparent déjà.
  v_warmup_upper_b := jsonb_set(
    v_warmup_upper_a, '{steps}',
    (v_warmup_upper_a -> 'steps') || (v_warmup_lower -> 'steps' -> -1)
  );

  for u in
    select pv.user_id
    from public.program_versions pv
    where pv.is_active
      and not exists (
        select 1 from public.program_versions m
        where m.user_id = pv.user_id and m.note like 'Programme maison%'
      )
  loop
    -- Catalogue. Les 13 premiers exercices sont ceux du programme ; les suivants sont des
    -- remplaçants et des variantes. Ceux de la version 1 au poids du corps (pompes, gainages,
    -- relevé de jambes, dead bug) servent tels quels.
    insert into public.exercises
      (user_id, slug, name, muscle_group, equipment, unit, tracks_load, alternative_slugs)
    select u.user_id, e.slug, e.name, e.muscle_group, e.equipment, 'reps', e.tracks_load, e.alternatives
    from (
      values
        ('squat-goblet', 'Goblet squat', 'Quadriceps', 'Haltère', true,
          array['squat-sumo-haltere', 'squat-bulgare']),
        ('fentes-arriere-goblet', 'Fentes arrière, haltère contre la poitrine', 'Quadriceps et fessiers', 'Haltère', true,
          array['squat-bulgare', 'step-up-haltere']),
        ('mollets-une-jambe', 'Mollets sur une jambe, sur une marche', 'Mollets', 'Haltère', true,
          '{}'::text[]),
        ('rowing-un-bras', 'Rowing un bras', 'Dos', 'Haltère', true,
          array['pullover-sol']),
        ('developpe-epaules-un-bras', 'Développé épaules un bras, debout', 'Épaules', 'Haltère', true,
          array['pompes-pieds-sureleves']),
        ('elevation-laterale-un-bras', 'Élévation latérale un bras', 'Épaules', 'Haltère', true,
          '{}'::text[]),
        ('extension-triceps-deux-mains', 'Extension triceps au-dessus de la tête', 'Triceps', 'Haltère', true,
          array['kickback-triceps']),
        ('sdt-une-jambe', 'Soulevé de terre sur une jambe', 'Ischio-jambiers', 'Haltère', true,
          array['sdt-roumain-haltere']),
        ('squat-bulgare', 'Squat bulgare, pied arrière sur une chaise', 'Quadriceps et fessiers', 'Haltère', true,
          array['fentes-arriere-goblet', 'step-up-haltere']),
        ('pont-fessier-une-jambe', 'Pont fessier sur une jambe', 'Fessiers', 'Poids du corps', false,
          array['pont-fessier-leste']),
        ('pullover-sol', 'Pull-over au sol, haltère à deux mains', 'Dos', 'Haltère', true,
          array['rowing-un-bras']),
        ('oiseau-un-bras', 'Oiseau un bras, buste penché', 'Arrière d''épaules', 'Haltère', true,
          '{}'::text[]),
        ('curl-un-bras', 'Curl un bras', 'Biceps', 'Haltère', true,
          array['curl-marteau-un-bras']),
        -- Remplaçants et variantes (hors programme). Le pont lesté, le soulevé de terre roumain et
        -- le développé au sol sont sortis du programme : à 9 kg au plus, ils deviendraient vite
        -- trop légers (revue du 17/12, § 5.5 ter de la conception).
        ('pont-fessier-leste', 'Pont fessier, haltère sur les hanches', 'Fessiers', 'Haltère', true,
          array['pont-fessier-une-jambe']),
        ('sdt-roumain-haltere', 'Soulevé de terre roumain, haltère à deux mains', 'Ischio-jambiers', 'Haltère', true,
          array['sdt-une-jambe']),
        ('developpe-sol-un-bras', 'Développé au sol un bras', 'Pectoraux', 'Haltère', true,
          array['pompes']),
        ('pompes-inclinees', 'Pompes, mains sur une chaise', 'Pectoraux', 'Poids du corps', false, '{}'::text[]),
        ('pompes-pieds-sureleves', 'Pompes, pieds sur une chaise', 'Pectoraux', 'Poids du corps', false, '{}'::text[]),
        ('squat-sumo-haltere', 'Squat sumo, haltère entre les jambes', 'Quadriceps et fessiers', 'Haltère', true, '{}'::text[]),
        ('step-up-haltere', 'Montée sur une marche', 'Quadriceps et fessiers', 'Haltère', true, '{}'::text[]),
        ('curl-marteau-un-bras', 'Curl marteau un bras', 'Biceps', 'Haltère', true, '{}'::text[]),
        ('kickback-triceps', 'Kickback triceps', 'Triceps', 'Haltère', true, '{}'::text[]),
        ('squat-poids-du-corps', 'Squat au poids du corps', 'Quadriceps', 'Poids du corps', false, '{}'::text[])
    ) as e (slug, name, muscle_group, equipment, tracks_load, alternatives)
    on conflict (user_id, slug) do nothing;

    -- Version suivante, créée inactive : une seule version active à la fois (index unique
    -- partiel), l'ancienne est désactivée avant que la nouvelle le soit.
    select coalesce(max(version), 0) + 1 into v_version
      from public.program_versions where user_id = u.user_id;

    insert into public.program_versions (user_id, version, is_active, note)
    values (
      u.user_id, v_version, false,
      'Programme maison 4 jours : un haltère réglable et le poids du corps. '
      || 'Double progression : quand toutes les séries atteignent le haut de la fourchette, '
      || 'passer à la charge suivante de l’haltère, ou à la variante plus dure au poids du corps. '
      || 'Repos : 90 s sur les deux premiers exercices, 60 s ensuite.'
    )
    returning id into v_version_id;

    insert into public.program_days (user_id, program_version_id, weekday, name, warmup, cooldown)
    values
      (u.user_id, v_version_id, 1, 'Bas du corps A', v_warmup_lower, v_cooldown_lower),
      (u.user_id, v_version_id, 2, 'Haut du corps A', v_warmup_upper_a, v_cooldown_upper),
      (u.user_id, v_version_id, 3, 'Bas du corps B', v_warmup_lower, v_cooldown_lower),
      (u.user_id, v_version_id, 4, 'Haut du corps B', v_warmup_upper_b, v_cooldown_upper);

    insert into public.program_exercises
      (user_id, program_day_id, exercise_id, position, target_sets, target_reps_min, target_reps_max, note)
    -- Un exercice présent deux jours (rowing, pompes, pont fessier sur une jambe) y a la même
    -- cible : le suivi des séances, le bilan et accept_proposal raisonnent par exercice, pas par
    -- jour. Fourchettes hautes et descentes lentes : l'haltère ne dépasse pas 9 kg.
    select u.user_id, d.id, e.id, p.position, p.target_sets, p.reps_min, p.reps_max, p.note
    from (
      values
        (1, 1, 'squat-goblet', 3, 12, 20, 'Lentes, descente en 3 s'),
        (1, 2, 'fentes-arriere-goblet', 3, 8, 12, 'Par jambe'),
        (1, 3, 'mollets-une-jambe', 3, 12, 20, 'Par jambe'),
        (1, 4, 'pont-fessier-une-jambe', 3, 10, 15, 'Par jambe'),
        (1, 5, 'gainage-planche', 3, 30, 45, null),
        (2, 1, 'pompes', 3, 8, 15, null),
        (2, 2, 'rowing-un-bras', 3, 12, 20, 'Par bras, 1 s de pause en haut'),
        (2, 3, 'developpe-epaules-un-bras', 3, 8, 15, 'Par bras'),
        (2, 4, 'elevation-laterale-un-bras', 3, 12, 20, 'Par bras'),
        (2, 5, 'extension-triceps-deux-mains', 3, 12, 20, 'Lentes, descente en 3 s'),
        (3, 1, 'sdt-une-jambe', 3, 8, 12, 'Par jambe, l’autre main sur une chaise'),
        (3, 2, 'squat-bulgare', 3, 8, 12, 'Par jambe'),
        (3, 3, 'pont-fessier-une-jambe', 3, 10, 15, 'Par jambe'),
        (3, 4, 'gainage-lateral', 3, 30, 45, 'Par côté'),
        (3, 5, 'releve-de-jambes', 3, 10, 15, null),
        (4, 1, 'rowing-un-bras', 3, 12, 20, 'Par bras, 1 s de pause en haut'),
        (4, 2, 'pompes', 3, 8, 15, null),
        (4, 3, 'pullover-sol', 3, 12, 20, 'Lentes, descente en 3 s'),
        (4, 4, 'oiseau-un-bras', 3, 12, 20, 'Par bras'),
        (4, 5, 'curl-un-bras', 3, 8, 15, 'Par bras')
    ) as p (weekday, position, slug, target_sets, reps_min, reps_max, note)
    join public.program_days d
      on d.program_version_id = v_version_id and d.weekday = p.weekday
    join public.exercises e
      on e.user_id = u.user_id and e.slug = p.slug;

    -- Un exercice de la version 1 absent du catalogue ferait une ligne de moins sans bruit :
    -- mieux vaut que la migration échoue entière.
    get diagnostics v_count = row_count;
    if v_count <> 20 then
      raise exception 'Programme maison incomplet : % exercices sur 20.', v_count;
    end if;

    update public.program_versions set is_active = false
      where user_id = u.user_id and is_active;
    update public.program_versions set is_active = true
      where id = v_version_id;

    -- Les propositions encore en attente visaient le programme de la salle : elles n'ont plus
    -- d'objet, et accept_proposal les refuserait de toute façon (changement de moins de deux
    -- semaines). Elles sont retirées plutôt que marquées refusées : Brayan ne les a pas refusées,
    -- et trois refus font taire une proposition (silencedKeys). La cible de protéines reste.
    delete from public.proposals
      where user_id = u.user_id and status = 'pending' and type <> 'protein_target';

    -- Le matériel de la maison et les charges possibles de l'haltère.
    insert into public.profile (user_id) values (u.user_id)
      on conflict (user_id) do nothing;
    update public.profile
      set available_equipment = array['Haltère', 'Poids du corps'],
          dumbbell_loads = array[1, 3, 5, 7, 9]::numeric(5, 2)[]
      where user_id = u.user_id;
  end loop;
end;
$data$;
