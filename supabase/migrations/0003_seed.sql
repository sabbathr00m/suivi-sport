-- Données de départ : catalogue d'exercices et programme 4 jours en version 1,
-- repris de docs/programme-muscu-4j.md.
--
-- Chaque ligne porte un user_id obligatoire, or le compte unique est créé à la main
-- après cette migration. Le seed est donc une fonction, appelée par un trigger à la
-- création du compte (et rejouée ici pour un compte qui existerait déjà).

-- ---------------------------------------------------------------------------
-- Ajustements de schéma révélés par le programme
-- ---------------------------------------------------------------------------

-- Gainage en secondes, exercices au poids du corps : le catalogue doit le dire.
alter table public.exercises
  add column unit text not null default 'reps' check (unit in ('reps', 'seconds')),
  add column tracks_load boolean not null default true;

comment on column public.exercises.unit is
  'Unité des « reps » : répétitions ou secondes (gainage).';
comment on column public.exercises.tracks_load is
  'Faux pour les exercices au poids du corps : la série se saisit sans charge.';

-- Une série au poids du corps n'a pas de charge. Quand elle est renseignée,
-- la contrainte check (load_kg > 0) continue de refuser zéro et les négatifs.
alter table public.session_sets alter column load_kg drop not null;

-- « 3 × 10 / jambe » : précision d'exécution rattachée à la ligne de programme.
alter table public.program_exercises add column note text;

-- ---------------------------------------------------------------------------
-- Seed
-- ---------------------------------------------------------------------------

create function public.seed_initial_data(p_user uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  v_version_id uuid;
begin
  -- Idempotent : ne rejoue rien si l'utilisateur a déjà un programme.
  if exists (select 1 from public.program_versions where user_id = p_user) then
    return;
  end if;

  insert into public.profile (user_id) values (p_user)
  on conflict (user_id) do nothing;

  -- Catalogue. Les 20 premiers exercices sont ceux du programme ; les suivants
  -- n'existent que comme solutions de remplacement quand une machine est prise.
  insert into public.exercises
    (user_id, slug, name, muscle_group, equipment, unit, tracks_load, alternative_slugs)
  values
    -- Lundi — Bas du corps A
    (p_user, 'presse-cuisses', 'Presse à cuisses', 'Quadriceps', 'Machine', 'reps', true,
      array['hack-squat', 'goblet-squat']),
    (p_user, 'leg-curl-allonge', 'Leg curl allongé', 'Ischio-jambiers', 'Machine', 'reps', true,
      array['leg-curl-assis', 'sdt-roumain-halteres']),
    (p_user, 'fentes-marchees-halteres', 'Fentes marchées haltères', 'Quadriceps et fessiers', 'Haltères', 'reps', true,
      array['fentes-arriere-halteres', 'split-squat-bulgare']),
    (p_user, 'mollets-debout', 'Mollets debout', 'Mollets', 'Machine', 'reps', true,
      array['mollets-presse', 'mollets-assis']),
    (p_user, 'gainage-planche', 'Gainage planche', 'Abdominaux', 'Poids du corps', 'seconds', false,
      array['gainage-lateral', 'dead-bug']),
    -- Mardi — Haut du corps A (poussée)
    (p_user, 'developpe-couche-halteres', 'Développé couché haltères', 'Pectoraux', 'Haltères', 'reps', true,
      array['developpe-couche-machine', 'pompes']),
    (p_user, 'developpe-militaire-machine', 'Développé militaire machine', 'Épaules', 'Machine', 'reps', true,
      array['developpe-epaules-halteres']),
    (p_user, 'tirage-vertical-poulie-haute', 'Tirage vertical poulie haute', 'Dos', 'Poulie', 'reps', true,
      array['tirage-vertical-prise-neutre', 'tirage-vertical-machine']),
    (p_user, 'elevations-laterales', 'Élévations latérales', 'Épaules', 'Haltères', 'reps', true,
      array['elevations-laterales-poulie']),
    (p_user, 'extensions-triceps-poulie', 'Extensions triceps poulie', 'Triceps', 'Poulie', 'reps', true,
      array['extension-triceps-nuque-haltere']),
    -- Mercredi — Bas du corps B
    (p_user, 'sdt-roumain-halteres', 'Soulevé de terre roumain haltères', 'Ischio-jambiers', 'Haltères', 'reps', true,
      array['leg-curl-assis', 'hip-thrust-machine']),
    (p_user, 'leg-extension', 'Leg extension', 'Quadriceps', 'Machine', 'reps', true,
      array['goblet-squat', 'split-squat-bulgare']),
    (p_user, 'presse-cuisses-pieds-hauts', 'Presse à cuisses (pieds hauts)', 'Fessiers et ischio-jambiers', 'Machine', 'reps', true,
      array['hip-thrust-machine', 'sdt-roumain-halteres']),
    (p_user, 'abducteurs-machine', 'Abducteurs machine', 'Fessiers', 'Machine', 'reps', true,
      array['abductions-elastique']),
    (p_user, 'releve-de-jambes', 'Relevé de jambes', 'Abdominaux', 'Poids du corps', 'reps', false,
      array['dead-bug', 'gainage-planche']),
    -- Jeudi — Haut du corps B (tirage)
    (p_user, 'rowing-assis-poulie-basse', 'Rowing assis poulie basse', 'Dos', 'Poulie', 'reps', true,
      array['rowing-machine', 'rowing-haltere-un-bras']),
    (p_user, 'tirage-vertical-prise-neutre', 'Tirage vertical prise neutre', 'Dos', 'Poulie', 'reps', true,
      array['tirage-vertical-poulie-haute', 'tirage-vertical-machine']),
    (p_user, 'developpe-incline-halteres', 'Développé incliné haltères', 'Pectoraux', 'Haltères', 'reps', true,
      array['developpe-incline-machine', 'developpe-couche-halteres']),
    (p_user, 'curl-biceps-halteres', 'Curl biceps haltères', 'Biceps', 'Haltères', 'reps', true,
      array['curl-poulie-basse', 'curl-marteau']),
    (p_user, 'face-pull-poulie', 'Face pull poulie', 'Arrière d''épaules', 'Poulie', 'reps', true,
      array['oiseau-halteres']),
    -- Solutions de remplacement (hors programme)
    (p_user, 'hack-squat', 'Hack squat', 'Quadriceps', 'Machine', 'reps', true, '{}'),
    (p_user, 'goblet-squat', 'Goblet squat', 'Quadriceps', 'Haltères', 'reps', true, '{}'),
    (p_user, 'leg-curl-assis', 'Leg curl assis', 'Ischio-jambiers', 'Machine', 'reps', true, '{}'),
    (p_user, 'fentes-arriere-halteres', 'Fentes arrière haltères', 'Quadriceps et fessiers', 'Haltères', 'reps', true, '{}'),
    (p_user, 'split-squat-bulgare', 'Split squat bulgare', 'Quadriceps et fessiers', 'Haltères', 'reps', true, '{}'),
    (p_user, 'mollets-presse', 'Mollets à la presse', 'Mollets', 'Machine', 'reps', true, '{}'),
    (p_user, 'mollets-assis', 'Mollets assis', 'Mollets', 'Machine', 'reps', true, '{}'),
    (p_user, 'gainage-lateral', 'Gainage latéral', 'Abdominaux', 'Poids du corps', 'seconds', false, '{}'),
    (p_user, 'dead-bug', 'Dead bug', 'Abdominaux', 'Poids du corps', 'reps', false, '{}'),
    (p_user, 'developpe-couche-machine', 'Développé couché machine', 'Pectoraux', 'Machine', 'reps', true, '{}'),
    (p_user, 'pompes', 'Pompes', 'Pectoraux', 'Poids du corps', 'reps', false, '{}'),
    (p_user, 'developpe-epaules-halteres', 'Développé épaules haltères', 'Épaules', 'Haltères', 'reps', true, '{}'),
    (p_user, 'tirage-vertical-machine', 'Tirage vertical machine', 'Dos', 'Machine', 'reps', true, '{}'),
    (p_user, 'elevations-laterales-poulie', 'Élévations latérales poulie', 'Épaules', 'Poulie', 'reps', true, '{}'),
    (p_user, 'extension-triceps-nuque-haltere', 'Extension triceps nuque haltère', 'Triceps', 'Haltères', 'reps', true, '{}'),
    (p_user, 'hip-thrust-machine', 'Hip thrust machine', 'Fessiers', 'Machine', 'reps', true, '{}'),
    (p_user, 'abductions-elastique', 'Abductions à l''élastique', 'Fessiers', 'Élastique', 'reps', false, '{}'),
    (p_user, 'rowing-machine', 'Rowing machine', 'Dos', 'Machine', 'reps', true, '{}'),
    (p_user, 'rowing-haltere-un-bras', 'Rowing haltère un bras', 'Dos', 'Haltères', 'reps', true, '{}'),
    (p_user, 'developpe-incline-machine', 'Développé incliné machine', 'Pectoraux', 'Machine', 'reps', true, '{}'),
    (p_user, 'curl-poulie-basse', 'Curl poulie basse', 'Biceps', 'Poulie', 'reps', true, '{}'),
    (p_user, 'curl-marteau', 'Curl marteau', 'Biceps', 'Haltères', 'reps', true, '{}'),
    (p_user, 'oiseau-halteres', 'Oiseau haltères', 'Arrière d''épaules', 'Haltères', 'reps', true, '{}');

  -- Programme version 1.
  insert into public.program_versions (user_id, version, is_active, note)
  values (
    p_user, 1, true,
    'Programme initial 4 jours. Montée en charge : semaines 1–2 lundi + mercredi, '
    || 'semaines 3–4 lundi, mercredi, jeudi, puis les 4 jours. '
    || 'Progression : +2,5 kg quand toutes les séries passent proprement.'
  )
  returning id into v_version_id;

  insert into public.program_days (user_id, program_version_id, weekday, name)
  values
    (p_user, v_version_id, 1, 'Bas du corps A'),
    (p_user, v_version_id, 2, 'Haut du corps A (poussée)'),
    (p_user, v_version_id, 3, 'Bas du corps B'),
    (p_user, v_version_id, 4, 'Haut du corps B (tirage)');

  insert into public.program_exercises
    (user_id, program_day_id, exercise_id, position, target_sets, target_reps_min, target_reps_max, note)
  select p_user, d.id, e.id, p.position, p.target_sets, p.reps, p.reps, p.note
  from (
    values
      (1, 1, 'presse-cuisses', 4, 10, null),
      (1, 2, 'leg-curl-allonge', 3, 12, null),
      (1, 3, 'fentes-marchees-halteres', 3, 10, 'Par jambe'),
      (1, 4, 'mollets-debout', 3, 15, null),
      (1, 5, 'gainage-planche', 3, 40, 'Secondes'),
      (2, 1, 'developpe-couche-halteres', 4, 10, null),
      (2, 2, 'developpe-militaire-machine', 3, 12, null),
      (2, 3, 'tirage-vertical-poulie-haute', 3, 12, null),
      (2, 4, 'elevations-laterales', 3, 15, null),
      (2, 5, 'extensions-triceps-poulie', 3, 12, null),
      (3, 1, 'sdt-roumain-halteres', 4, 10, null),
      (3, 2, 'leg-extension', 3, 12, null),
      (3, 3, 'presse-cuisses-pieds-hauts', 3, 12, null),
      (3, 4, 'abducteurs-machine', 3, 15, null),
      (3, 5, 'releve-de-jambes', 3, 12, null),
      (4, 1, 'rowing-assis-poulie-basse', 4, 10, null),
      (4, 2, 'tirage-vertical-prise-neutre', 3, 12, null),
      (4, 3, 'developpe-incline-halteres', 3, 12, null),
      (4, 4, 'curl-biceps-halteres', 3, 12, null),
      (4, 5, 'face-pull-poulie', 3, 15, null)
  ) as p (weekday, position, slug, target_sets, reps, note)
  join public.program_days d
    on d.program_version_id = v_version_id and d.weekday = p.weekday
  join public.exercises e
    on e.user_id = p_user and e.slug = p.slug;
end;
$fn$;

-- Fonction interne : personne ne l'appelle via l'API.
revoke all on function public.seed_initial_data(uuid) from public, anon, authenticated;

create function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $fn$
begin
  perform public.seed_initial_data(new.id);
  return new;
end;
$fn$;

revoke all on function public.handle_new_user() from public, anon, authenticated;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Compte déjà créé avant cette migration : on le sert aussi.
do $$
declare
  u record;
begin
  for u in select id from auth.users loop
    perform public.seed_initial_data(u.id);
  end loop;
end $$;
