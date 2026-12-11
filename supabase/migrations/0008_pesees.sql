-- Deux pesées par jour, le poids d'Apple Santé (décision de Brayan du 11/12/2026). Ajouts seulement.
-- Brayan se pèse au lever et le soir ; sa balance écrit dans Apple Santé et Health Auto Export
-- envoie chaque pesée avec son heure (automatisation à part, « Summarize Data » désactivé).
-- À appliquer AVANT de déployer le code qui lit ces tables.
--
-- measurements ne change pas : l'app d'avant (414f7cc), encore ouverte sur l'iPhone tant qu'elle
-- n'est pas fermée, y lit et y écrit poids ET tour de taille obligatoires, et plante dès que la
-- dernière ligne n'a pas de poids (formatNumber(null) au lancement) ; un retour en arrière du code
-- ferait de même. Ses lignes restent l'historique des pesées hebdomadaires, comptées comme pesées
-- du matin ; la nouvelle app n'y écrit plus.

-- Pesées horodatées : la balance (/api/health, clé secrète) ou une saisie à la main (l'app).
-- 500 kg au plus : au-delà, ce n'est pas une pesée (même borne que /api/health et le bilan).
create table public.weigh_ins (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  measured_at timestamptz not null,
  weight_kg numeric(5, 2) not null check (weight_kg > 0 and weight_kg <= 500),
  source text not null check (source in ('sante', 'manuel')),
  created_at timestamptz not null default now(),
  -- Chaque envoi repasse sur la veille et le jour : la même pesée se met à jour, sans doublon.
  unique (user_id, measured_at)
);

-- Tour de taille et mensurations, sans poids : une ligne par jour, au moins une valeur. Une
-- nouvelle saisie remplace les quatre valeurs du jour.
create table public.tape_measurements (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  measured_on date not null,
  waist_cm numeric(5, 1) check (waist_cm > 0),
  arm_cm numeric(5, 1) check (arm_cm > 0),
  thigh_cm numeric(5, 1) check (thigh_cm > 0),
  chest_cm numeric(5, 1) check (chest_cm > 0),
  created_at timestamptz not null default now(),
  check (num_nonnulls(waist_cm, arm_cm, thigh_cm, chest_cm) > 0),
  unique (user_id, measured_on)
);

-- Propriétaire seul, en lecture et en écriture (modèle de 0002_rls.sql) ; /api/health écrit avec
-- la clé secrète, qui passe outre.
alter table public.weigh_ins enable row level security;
create policy "weigh_ins_owner" on public.weigh_ins
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

alter table public.tape_measurements enable row level security;
create policy "tape_measurements_owner" on public.tape_measurements
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

-- Journal des envois : le nombre de pesées reçues. Défaut 0 : le code d'avant insère sans la nommer.
alter table public.health_syncs
  add column weigh_ins integer not null default 0 check (weigh_ins >= 0);
