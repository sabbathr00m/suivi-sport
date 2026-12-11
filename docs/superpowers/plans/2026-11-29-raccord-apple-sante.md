# Raccord Apple Santé — Plan d'implémentation

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal :** Faire arriver chaque jour les mesures de l'Apple Watch de Brayan dans l'app, et les mettre au service du bilan hebdomadaire : chiffres, signaux, contexte des propositions et commentaire de l'IA.

**Architecture :** Health Auto Export, sur l'iPhone, envoie les 7 derniers jours à une fonction Vercel protégée par un jeton secret. Elle traduit ce JSON dans notre modèle et l'écrit dans quatre tables Supabase, par upserts idempotents. L'app lit ces tables sous RLS, calcule chiffres et signaux santé par des fonctions pures, puis les transmet à `/api/review`, qui interroge désormais le modèle chaque semaine et filtre son commentaire en code.

**Tech Stack :** Vercel Functions (Node, handlers Web), Supabase (Postgres, RLS, supabase-js avec la clé secrète côté serveur), Zod 4, React 18, TypeScript 7, Vitest 5. Aucune nouvelle dépendance.

**Spec :** `docs/superpowers/specs/2026-11-29-raccord-apple-sante-design.md`, qui complète `docs/superpowers/specs/2026-11-16-app-suivi-sport-design.md`.
**Plan précédent :** `docs/superpowers/plans/2026-11-16-app-suivi-sport-ia.md`, fusionné dans `master` (`7647424`).

## Global Constraints

- Pas de calories : ni énergie active, ni énergie au repos, ni calories d'entraînement. Le serveur ne les lit pas, la base ne peut pas les stocker.
- Pas de données médicales : ECG, rythme irrégulier, oxygène sanguin, température du poignet, fréquence respiratoire, perturbations respiratoires.
- L'IA ne reçoit que des signaux et des chiffres calculés de façon déterministe, jamais les données brutes.
- `HEALTH_INGEST_TOKEN`, `SUPABASE_SECRET_KEY` et `HEALTH_USER_ID` vivent côté serveur uniquement : jamais préfixés `VITE_`, jamais dans un fichier versionné. Brayan saisit lui-même les valeurs secrètes, qui ne passent pas par la conversation.
- Aucune valeur mesurée dans un journal, ni en base ni dans les logs Vercel.
- Un envoi réécrit des jours, il n'efface rien.
- Les seuils sont des constantes exportées et nommées, avec les valeurs du §9.4 de la conception.
- Imports relatifs avec l'extension `.js` dans tout le code chargé par `api/` : Vercel charge ces modules en ESM natif.
- Tests de `api/` dans l'environnement node de Vitest, avec l'en-tête `// @vitest-environment node`.
- Migrations additives. Avant toute opération sur la base, `get_project` (MCP Supabase, projet `glstzsrbwocrpruvvurd`) doit renvoyer `ACTIVE_HEALTHY` : l'offre gratuite met le projet en pause.
- Aucun déploiement en production sans l'accord explicite de Brayan.
- Commandes : `npx vitest run <fichiers>` (sans préfixe `rtk`), `npx tsc -b` puis vérifier que le code de sortie vaut 0, `npm run lint`, `npm run build`.
- Écrire les fichiers qui contiennent des apostrophes avec l'outil Write, pas dans un heredoc.
- Un commit par tâche.

## Review Focus

- **Nuit « au lit » sans sommeil mesuré** (montre en charge, iPhone seul) : ce n'est pas une nuit de 0 h. Elle est ignorée, sinon `short_sleep` se déclencherait à tort. *(Tâche 2)*
- **Nom ou unité inattendus dans l'envoi :** la mesure est ignorée et signalée par son nom, jamais écrite avec une valeur fausse. *(Tâche 2)*
- **Jeton collé avec un espace ou un retour à la ligne**, dans Vercel ou dans l'en-tête : il reste reconnu. *(Tâche 3)*
- **Import de plusieurs années d'historique :** écrit par lots de 500 lignes au plus. *(Tâche 3)*
- **Synchronisation juste après minuit, heure de Paris :** elle compte pour le jour même, pas pour la veille du calendrier UTC. *(Tâche 5)*

---

## Structure des fichiers

| Fichier | Responsabilité |
|---|---|
| `supabase/migrations/0007_sante.sql` | Tables santé, RLS en lecture seule, colonne `weekly_reviews.commentary` |
| `src/lib/database.types.ts` | Types compacts de la base, mis à jour |
| `src/lib/domain/healthMetrics.ts` | Liste blanche des mesures, partagée par le serveur et l'app |
| `api/_lib/healthAutoExport.ts` | Adaptateur pur : JSON de Health Auto Export → nos lignes |
| `api/_lib/healthStore.ts` | Écritures santé avec la clé secrète, par lots |
| `api/health.ts` | Réception authentifiée par jeton |
| `src/lib/domain/health.ts` | Chiffres santé, signaux santé, état de la synchronisation |
| `api/_lib/commentary.ts` | Validation du commentaire de l'IA |
| `docs/raccord-apple-sante-reglage.md` | Guide de réglage de l'iPhone |

Modifiés : `signals.ts`, `weeklyReview.ts`, `format.ts`, `api/_lib/schemas.ts`, `api/_lib/guards.ts`, `api/_lib/reviewStore.ts`, `api/review.ts`, `reviewApi.ts`, `useWeeklyReview.ts`, `WeeklyReviewPage.tsx`, `reviewText.ts`, `.env.example`, et le §3 de la spec d'origine.

---

### Task 1 : Schéma santé

**Files:**
- Create: `supabase/migrations/0007_sante.sql`
- Modify: `src/lib/database.types.ts`

**Interfaces:**
- Produces :
  - `health_daily (user_id, day, metric, value, updated_at)`, clé `(user_id, day, metric)` ;
  - `health_sleep (user_id, night, asleep_h, deep_h, core_h, rem_h, awake_h, in_bed_h, sleep_start, sleep_end, updated_at)`, clé `(user_id, night)` ;
  - `health_workouts (user_id, external_id, kind, started_at, ended_at, duration_s, avg_hr, max_hr, distance_km, updated_at)`, clé `(user_id, external_id)` ;
  - `health_syncs (id, user_id, received_at, automation, days, nights, workouts, ignored)` ;
  - `weekly_reviews.commentary jsonb not null default '[]'`.

- [ ] **Step 1 : Écrire la migration**

Conventions du schéma existant : `user_id uuid not null default auth.uid() references auth.users (id) on delete cascade` et `updated_at timestamptz not null default now()` sur chaque table. Valeurs fixées par la conception :
- `health_daily.metric text not null check (metric in ('steps', 'resting_hr', 'hrv', 'vo2max', 'distance_km', 'flights', 'exercise_min', 'stand_hours', 'hr_recovery'))` et `value numeric(10, 2) not null check (value >= 0)`.
- Durées de sommeil en `numeric(4, 2)`, comprises entre 0 et 24. `asleep_h` est `not null`, les autres durées et les deux horaires sont nullables.
- `health_workouts` : `duration_s integer not null check (duration_s >= 0)`, `check (ended_at >= started_at)`, index `(user_id, started_at)`. Aucune colonne d'énergie.
- `health_syncs` : `id uuid primary key default gen_random_uuid()`, `received_at timestamptz not null default now()`, `automation text`, compteurs `integer not null default 0 check (… >= 0)`, `ignored text[] not null default '{}'`, index `(user_id, received_at desc)`.
- RLS activée sur les quatre tables, avec une seule policy chacune : `for select to authenticated using ((select auth.uid()) = user_id)`. Aucune policy d'écriture.
- `alter table public.weekly_reviews add column commentary jsonb not null default '[]'::jsonb;`
- En-tête : « Raccord Apple Santé (docs/superpowers/specs/2026-11-29-raccord-apple-sante-design.md). Ajouts seulement. »

- [ ] **Step 2 : Vérifier l'état du projet Supabase**

Run : `get_project` (MCP Supabase).
Expected : `ACTIVE_HEALTHY`. Sinon, le dire à Brayan avant toute restauration.

- [ ] **Step 3 : Appliquer la migration**

Run : `apply_migration`, nom `0007_sante`, contenu du fichier.
Expected : succès.

- [ ] **Step 4 : Vérifier sur la vraie base**

Run (`execute_sql`) :
```sql
select tablename, rowsecurity from pg_tables
  where schemaname = 'public' and tablename like 'health\_%' order by 1;
select tablename, cmd from pg_policies
  where schemaname = 'public' and tablename like 'health\_%' order by 1;
do $$ begin
  insert into public.health_daily (user_id, day, metric, value)
    values ((select id from auth.users limit 1), '2000-01-01', 'active_energy', 1);
  raise exception 'la liste blanche a laissé passer active_energy';
exception when check_violation then raise notice 'refus attendu';
end $$;
```
Expected : quatre tables avec `rowsecurity = true`, quatre policies `SELECT`, la notice « refus attendu » et aucune ligne écrite. Puis `get_advisors` (sécurité) : aucune alerte nouvelle sur les tables santé.

- [ ] **Step 5 : Mettre à jour `src/lib/database.types.ts`**

Ajouter `HealthDailyRow`, `HealthSleepRow`, `HealthWorkoutRow` et `HealthSyncRow`, avec leurs entrées `Table<…>` (dans `Optional`, les colonnes qui ont une valeur par défaut ou sont nullables). Ajouter `commentary: Json` à `WeeklyReviewRow` et à sa liste `Optional`. Mettre à jour la liste des migrations dans le commentaire d'en-tête.

- [ ] **Step 6 : Vérifier**

Run : `npx tsc -b` puis `npm test`
Expected : code de sortie 0, suite au vert.

- [ ] **Step 7 : Commit**

```bash
git add supabase/migrations/0007_sante.sql src/lib/database.types.ts
git commit -m "feat: tables santé et commentaire du bilan"
```

---

### Task 2 : Adaptateur Health Auto Export

**Files:**
- Create: `src/lib/domain/healthMetrics.ts`
- Create: `api/_lib/healthAutoExport.ts`
- Create: `tests/api/healthAutoExportFixtures.ts`
- Test: `tests/api/healthAutoExport.test.ts`

**Interfaces:**
- Produces (`healthMetrics.ts`) :
  ```ts
  export const HEALTH_METRICS = ['steps', 'resting_hr', 'hrv', 'vo2max', 'distance_km', 'flights',
    'exercise_min', 'stand_hours', 'hr_recovery'] as const
  export type HealthMetric = (typeof HEALTH_METRICS)[number]
  /** Cumuls de la journée : de deux sources pour un même jour, on garde la plus grande valeur. */
  export const CUMULATIVE_METRICS: readonly HealthMetric[]  // steps, distance_km, flights, exercise_min, stand_hours
  ```
- Produces (`healthAutoExport.ts`) :
  ```ts
  export type DailyRow = { day: string; metric: HealthMetric; value: number }
  export type SleepRow = { night: string; asleepH: number; deepH: number | null; coreH: number | null
    remH: number | null; awakeH: number | null; inBedH: number | null
    sleepStart: string | null; sleepEnd: string | null }
  export type WorkoutRow = { externalId: string; kind: string; startedAt: string; endedAt: string
    durationS: number; avgHr: number | null; maxHr: number | null; distanceKm: number | null }
  export type HealthBatch = { daily: DailyRow[]; nights: SleepRow[]; workouts: WorkoutRow[]; ignored: string[] }
  export const HAE_METRIC_NAMES: Record<string, HealthMetric>
  /** « 2026-11-28 23:52:00 +0100 » → jour local et instant ISO ; `null` si illisible. */
  export function haeDate(text: string): { day: string; iso: string } | null
  /** `null` si le corps n'a pas la forme `{ data: { metrics?, workouts? } }`. */
  export function fromHealthAutoExport(payload: unknown): HealthBatch | null
  ```
- Produces (fixtures) : `metricsPayload` et `workoutsPayload`, réutilisés par la tâche 3.

- [ ] **Step 1 : Confirmer les noms et les formes de Health Auto Export**

Lire https://help.healthyapps.dev/en/health-auto-export/export-format/health-metrics et https://help.healthyapps.dev/en/health-auto-export/export-format/workouts. Noms attendus dans `HAE_METRIC_NAMES` : `step_count` → `steps`, `resting_heart_rate` → `resting_hr`, `heart_rate_variability` → `hrv`, `vo2_max` → `vo2max`, `walking_running_distance` → `distance_km`, `flights_climbed` → `flights`, `apple_exercise_time` → `exercise_min`, `apple_stand_hour` → `stand_hours`, et le nom de la récupération cardio → `hr_recovery`. Aligner les fixtures sur la documentation : champs du sommeil résumé, fréquence cardiaque et distance d'un entraînement au format v2. Un écart se corrige dans les fixtures, jamais dans les résultats attendus ci-dessous.

- [ ] **Step 2 : Écrire les fixtures**

`metricsPayload` doit produire exactement ces cinq lignes quotidiennes, cette nuit et ces deux mesures ignorées :
```ts
export const metricsPayload = {
  data: {
    metrics: [
      { name: 'step_count', units: 'count', data: [
        { date: '2026-11-27 00:00:00 +0100', qty: 9120, source: 'Apple Watch' },
        { date: '2026-11-27 00:00:00 +0100', qty: 8432, source: 'iPhone' },
        { date: '2026-11-28 00:00:00 +0100', qty: 7015 } ] },
      { name: 'resting_heart_rate', units: 'count/min', data: [{ date: '2026-11-28 00:00:00 +0100', qty: 57 }] },
      { name: 'heart_rate_variability', units: 'ms', data: [
        { date: '2026-11-28 00:00:00 +0100', qty: 44 }, { date: '2026-11-28 00:00:00 +0100', qty: 50 } ] },
      { name: 'walking_running_distance', units: 'm', data: [{ date: '2026-11-28 00:00:00 +0100', qty: 5400 }] },
      { name: 'active_energy', units: 'kcal', data: [{ date: '2026-11-28 00:00:00 +0100', qty: 512 }] },
      { name: 'blood_oxygen_saturation', units: '%', data: [{ date: '2026-11-28 00:00:00 +0100', qty: 97 }] },
      { name: 'sleep_analysis', units: 'hr', data: [{
        date: '2026-11-29 00:00:00 +0100', totalSleep: 6.75, asleep: 0, core: 3.9, deep: 1.05, rem: 1.8,
        awake: 0.4, inBed: 7.3, sleepStart: '2026-11-28 23:52:00 +0100', sleepEnd: '2026-11-29 07:10:00 +0100' }] },
    ],
  },
}
```
`workoutsPayload` contient une marche (`id: 'A1B2-C3'`, `name: 'Outdoor Walk'`, de `2026-11-28 17:05:00 +0100` à `2026-11-28 17:52:00 +0100`, `duration: 2820`, énergie active de 210 kcal, distance de 3,9 km, fréquence cardiaque moyenne 112 et maximale 131) et une séance de musculation (`id: 'D4E5-F6'`, `name: 'Traditional Strength Training'`, de `2026-11-27 19:02:00 +0100` à `2026-11-27 19:55:00 +0100`, `duration: 3180`, sans fréquence cardiaque ni distance).

- [ ] **Step 3 : Écrire les tests en échec**

```ts
test('les cumuls gardent la plus grande valeur du jour, les autres la moyenne', () => {
  expect(fromHealthAutoExport(metricsPayload)!.daily).toEqual(expect.arrayContaining([
    { day: '2026-11-27', metric: 'steps', value: 9120 },
    { day: '2026-11-28', metric: 'steps', value: 7015 },
    { day: '2026-11-28', metric: 'resting_hr', value: 57 },
    { day: '2026-11-28', metric: 'hrv', value: 47 },
  ]))
})
test('une distance en mètres ou en miles est convertie en kilomètres', ...)
  // 5400 m → 5.4 ; 2 mi → 3.219 (arrondi à 3 décimales)
test('une unité de distance inconnue est ignorée et signalée par nom', ...)
  // units 'ft' → aucune ligne distance_km, ignored contient 'walking_running_distance (ft)'
test('calories et données médicales sont ignorées et signalées par nom', ...)
  // ignored toEqual ['active_energy', 'blood_oxygen_saturation']
test('une nuit est datée du jour du réveil', ...)
  // nights toEqual [{ night: '2026-11-29', asleepH: 6.75, deepH: 1.05, coreH: 3.9, remH: 1.8, awakeH: 0.4,
  //   inBedH: 7.3, sleepStart: '2026-11-28T23:52:00+01:00', sleepEnd: '2026-11-29T07:10:00+01:00' }]
test('une nuit au lit sans sommeil mesuré est ignorée', ...)
  // totalSleep 0, inBed 8.1 → nights toEqual []
test('un entraînement garde durée, fréquence cardiaque et distance, jamais ses calories', ...)
  // workouts toEqual [
  //   { externalId: 'A1B2-C3', kind: 'Outdoor Walk', startedAt: '2026-11-28T17:05:00+01:00',
  //     endedAt: '2026-11-28T17:52:00+01:00', durationS: 2820, avgHr: 112, maxHr: 131, distanceKm: 3.9 },
  //   { externalId: 'D4E5-F6', kind: 'Traditional Strength Training', startedAt: '2026-11-27T19:02:00+01:00',
  //     endedAt: '2026-11-27T19:55:00+01:00', durationS: 3180, avgHr: null, maxHr: null, distanceKm: null } ]
  // et JSON.stringify(workouts) ne correspond pas à /energy|kcal|calor/i
test('une date en heure d été garde son jour local', ...)
  // haeDate('2026-03-29 00:30:00 +0200') toEqual { day: '2026-03-29', iso: '2026-03-29T00:30:00+02:00' }
test('une valeur négative ou non numérique est ignorée', ...)
  // qty -5 et qty 'abc' → aucune ligne
test('un corps sans data n est pas un envoi Health Auto Export', ...)
  // fromHealthAutoExport({}), (null) et ({ data: 3 }) valent null
```

- [ ] **Step 4 : Lancer les tests et vérifier l'échec**

Run : `npx vitest run tests/api/healthAutoExport.test.ts`
Expected : FAIL, module introuvable.

- [ ] **Step 5 : Implémenter `healthMetrics.ts` et `healthAutoExport.ts`**

Lecture tolérante : une entrée invalide est sautée, le reste passe. `ignored` contient des noms uniques, triés. Conversions de distance : `km` × 1, `m` × 0,001, `mi` × 1,609344, arrondi à 3 décimales. La nuit est datée par `haeDate(sleepEnd).day`, ou à défaut par le jour de `date`. Une nuit dont `totalSleep <= 0` est écartée. Les champs d'énergie et le tracé GPS ne sont jamais lus.

- [ ] **Step 6 : Lancer les tests et vérifier le succès**

Run : `npx vitest run tests/api/healthAutoExport.test.ts`, puis `npx tsc -b` et `npm run lint`
Expected : PASS, code de sortie 0, aucune erreur.

- [ ] **Step 7 : Commit**

```bash
git add src/lib/domain/healthMetrics.ts api/_lib/healthAutoExport.ts tests/api/healthAutoExport*.ts
git commit -m "feat: adaptateur Health Auto Export"
```

---

### Task 3 : Réception `/api/health`

**Files:**
- Create: `api/_lib/healthStore.ts`
- Create: `api/health.ts`
- Modify: `.env.example`
- Test: `tests/api/health.test.ts`

**Interfaces:**
- Consumes : `fromHealthAutoExport`, `DailyRow`, `SleepRow`, `WorkoutRow` (tâche 2), `metricsPayload` et `workoutsPayload`.
- Produces :
  ```ts
  // api/_lib/healthStore.ts
  export type SyncRecord = { automation: string | null; days: number; nights: number; workouts: number; ignored: string[] }
  export interface HealthStore {
    upsertDaily(rows: DailyRow[]): Promise<void>
    upsertNights(rows: SleepRow[]): Promise<void>
    upsertWorkouts(rows: WorkoutRow[]): Promise<void>
    recordSync(sync: SyncRecord): Promise<void>
  }
  export const UPSERT_CHUNK = 500
  export function inChunks<T>(rows: T[], size?: number): T[][]
  /** Écrit au nom de HEALTH_USER_ID avec SUPABASE_SECRET_KEY ; lève une erreur si une variable manque. */
  export function supabaseHealthStore(): HealthStore
  // api/health.ts
  export function tokenMatches(authorization: string | null, expected: string | undefined): boolean
  export async function POST(request: Request): Promise<Response>
  ```
  Réponse 200 : `{ received: { days, nights, workouts }, ignored: string[] }`.

- [ ] **Step 1 : Écrire les tests en échec**

`supabaseHealthStore` est remplacé par un store en mémoire, sur le modèle de `tests/api/review.test.ts` : lignes indexées par `day|metric`, `night` et `externalId`, comme les clés en base. `HEALTH_INGEST_TOKEN` vaut `secret-de-test` (`vi.stubEnv`).
```ts
test('/api/health répond 401 sans jeton, sans créer de store', ...)
test('/api/health répond 401 avec un mauvais jeton, de même longueur ou non', ...)
test('/api/health refuse tout quand HEALTH_INGEST_TOKEN manque', ...)  // 401 et console.error appelé
test('un jeton collé avec un espace ou un retour à la ligne reste reconnu', ...)
  // variable 'secret-de-test\n', en-tête 'Bearer  secret-de-test ' → 200
test('un corps qui n est pas un envoi Health Auto Export répond 400', ...)  // { foo: 1 } et JSON illisible
test('un envoi valide est traduit, écrit et journalisé', ...)
  // en-tête automation-name: Mesures → 200, received { days: 5, nights: 1, workouts: 0 },
  // ignored ['active_energy', 'blood_oxygen_saturation'], recordSync appelé avec
  // { automation: 'Mesures', days: 5, nights: 1, workouts: 0, ignored: [...] }
test('recevoir deux fois le même envoi laisse la base identique', ...)
test('aucune valeur mesurée n apparaît dans les journaux', ...)
  // upsertDaily rejette une erreur { code: '23514', message: 'Failing row contains (… 9120 …)' } ;
  // aucun argument de console.log/info/warn/error ne contient '9120' ni '6.75'
test('une écriture en échec répond 502 sans détail', ...)
  // 502, corps { error: 'Réception indisponible pour le moment.' }
test('inChunks découpe 1201 lignes en lots de 500, 500 et 201', ...)
```

- [ ] **Step 2 : Lancer les tests et vérifier l'échec**

Run : `npx vitest run tests/api/health.test.ts`
Expected : FAIL, module introuvable.

- [ ] **Step 3 : Implémenter `tokenMatches` et `POST` dans `api/health.ts`**

`tokenMatches` : en-tête de la forme `/^Bearer\s+(.+)$/i`, les deux valeurs débarrassées de leurs espaces de bord, puis comparaison par `timingSafeEqual` des empreintes SHA-256. Attendu absent ou vide : `false`. Seul `POST` est exporté : Vercel répond 405 aux autres méthodes. `POST` : jeton (401, avant toute lecture du corps), JSON (400), `fromHealthAutoExport` (400 si `null`), puis écritures et `recordSync` (`automation` = en-tête `automation-name`), et 200. Journaux : `console.info('Envoi santé reçu', { days, nights, workouts, ignored })` en cas de succès. En cas d'échec, seulement `console.error('Réception santé en échec', { code })` : le message d'une erreur Postgres peut contenir la ligne refusée, donc des valeurs mesurées.

- [ ] **Step 4 : Implémenter `api/_lib/healthStore.ts`**

`createClient<Database>(VITE_SUPABASE_URL, SUPABASE_SECRET_KEY)`, sans session, comme `reviewStore.ts`. Chaque ligne passe en snake_case, avec `user_id: HEALTH_USER_ID` et `updated_at` à l'heure de l'envoi. Les upserts se font par lots `inChunks`, avec `onConflict` `user_id,day,metric`, `user_id,night` et `user_id,external_id`.

- [ ] **Step 5 : Lancer les tests et vérifier le succès**

Run : `npx vitest run tests/api/health.test.ts`, puis `npx tsc -b` et `npm run lint`
Expected : PASS, code de sortie 0, aucune erreur.

- [ ] **Step 6 : Documenter les variables et vérifier le bundle**

Ajouter à `.env.example`, sous le commentaire « Côté serveur (Vercel) uniquement, jamais préfixées VITE_ », les noms `ANTHROPIC_API_KEY=`, `HEALTH_INGEST_TOKEN=`, `SUPABASE_SECRET_KEY=` et `HEALTH_USER_ID=`, sans valeur.
Run : `npm run build`, puis `grep -rE "HEALTH_INGEST_TOKEN|SUPABASE_SECRET_KEY|sb_secret" dist`
Expected : build réussi, aucune occurrence.

- [ ] **Step 7 : Commit**

```bash
git add api/health.ts api/_lib/healthStore.ts tests/api/health.test.ts .env.example
git commit -m "feat: réception des données Apple Santé"
```

- [ ] **Step 8 : Variables d'environnement, par Brayan**

Brayan génère le jeton dans son terminal : `node -e "console.log(require('node:crypto').randomBytes(32).toString('base64url'))"`, et le range dans son gestionnaire de mots de passe : il le recollera dans Health Auto Export (tâche 4). Il ajoute ensuite les trois variables :
- `npx vercel@latest env add HEALTH_INGEST_TOKEN production --sensitive`, avec le jeton ;
- `npx vercel@latest env add SUPABASE_SECRET_KEY production --sensitive`, avec la clé secrète du tableau de bord Supabase (Project Settings → API Keys) ;
- `npx vercel@latest env add HEALTH_USER_ID production`, avec l'identifiant de son compte (`select id from auth.users`, via `execute_sql` : ce n'est pas un secret).

Vérifier (`filter_project_envs`, MCP Vercel) : les trois noms existent en production.

- [ ] **Step 9 : Déployer, avec l'accord explicite de Brayan**

Ce premier déploiement depuis la fusion met aussi en ligne le chat et le bilan du plan IA. Sans `ANTHROPIC_API_KEY`, ils répondent 502 (voir la passation du plan IA). Lancer la commande depuis un dossier lié au projet Vercel : `C:\Users\Brayan\suivi-sport` a son `.vercel/project.json`, qu'un worktree doit d'abord recopier.
Run : `npx vercel@latest deploy --prod`, puis `curl -s -o /dev/null -w "%{http_code}" -X POST https://suivi-sport-beta.vercel.app/api/health`
Expected : déploiement réussi, `401`.

---

### Task 4 : Réglage de l'iPhone et import de l'historique

**Files:**
- Create: `docs/raccord-apple-sante-reglage.md`

**Interfaces:**
- Consumes : `/api/health` en production (tâche 3), tables santé (tâche 1).
- Produces : l'historique et les envois quotidiens en base, et des noms de mesures confirmés.

- [ ] **Step 1 : Écrire le guide de réglage, pour Brayan**

Sections, dans l'ordre :
1. **Installation** de Health Auto Export : l'essai de 7 jours démarre maintenant.
2. **Automatisation « Mesures » :** type REST API, URL `https://suivi-sport-beta.vercel.app/api/health`, en-tête `Authorization` = `Bearer <jeton>`, données Health Metrics. Mesures : Step Count, Resting Heart Rate, Heart Rate Variability, VO2 Max, Walking + Running Distance, Flights Climbed, Apple Exercise Time, Apple Stand Hour, Cardio Recovery, Sleep Analysis. Données résumées (Summarize Data), regroupement par jour, plage « Previous 7 Days », fréquence de 6 heures, envoi en lots (Batch Requests).
3. **Automatisation « Entraînements » :** données Workouts au format v2, sans tracé ni mesures détaillées, plage « Previous 7 Days », fréquence de 6 heures.
4. **Envoi en arrière-plan :** actualisation en arrière-plan activée, mode économie d'énergie coupé.
5. **Automatisation Raccourcis :** App → l'app choisie par Brayan → « Est ouverte » → « Exécuter immédiatement », puis les actions « Run Custom Automation » Mesures et Entraînements. *Révisé le 11 décembre 2026 : une troisième automatisation, « Mesures du jour », envoie la journée en cours toutes les heures, et le Raccourci la lance avant les deux autres (spec, révisions du 11 décembre 2026 aux §8 et §12). Après la mise en ligne des pesées, « Pesées » (le poids seul, données non résumées, plage « Default », toutes les heures) passe en tête du Raccourci, et « Pesées (rattrapage) » (mêmes réglages, plage « Previous 7 Days », une fois par jour) rattrape les pesées restées sur l'iPhone.*
6. **Import de l'historique :** Export Existing Data → Manual Upload, du premier jour disponible jusqu'à hier, par tranches d'un an si l'envoi est long, app ouverte et iPhone déverrouillé.
7. **Changer de jeton :** variable Vercel et en-tête, les deux.

Reprendre les libellés exacts de ce que Brayan voit à l'écran.

- [ ] **Step 2 : Réglage par Brayan, guidé**

Brayan suit le guide. Le jeton ne passe pas par la conversation.

- [ ] **Step 3 : Contrôler le journal et les mesures reçues**

Run (`execute_sql`, après `get_project`) :
```sql
select received_at, automation, days, nights, workouts, ignored
  from public.health_syncs order by received_at desc limit 10;
select metric, count(*), min(day), max(day) from public.health_daily group by metric order by metric;
select count(*), min(night), max(night) from public.health_sleep;
```
Expected : des envois « Mesures » ; chaque mesure cochée est présente (VO2 max et récupération cardio peuvent être rares) ; `ignored` ne contient le nom d'aucune mesure cochée. Sinon, corriger `HAE_METRIC_NAMES` dans un commit à part, test d'abord (tâche 2), redéployer avec l'accord de Brayan, puis relancer l'envoi manuel de la période.

- [ ] **Step 4 : Comparer les pas avec l'app Santé**

Brayan relève dans Santé les totaux des trois derniers jours complets.
Run : `select day, value from public.health_daily where metric = 'steps' order by day desc limit 4;`
Expected : mêmes totaux, à 1 % près. Sinon, régler les sources préférées de Health Auto Export sur la seule Apple Watch, renvoyer les 7 derniers jours et recomparer.

- [ ] **Step 5 : Contrôler le sommeil**

Run : `select night, asleep_h from public.health_sleep order by night desc limit 2;`
Expected : la nuit datée d'aujourd'hui a la durée de sommeil totale que Santé affiche pour la nuit dernière.

- [ ] **Step 6 : Contrôler l'automatisation de Raccourcis**

Brayan ouvre l'app choisie.
Expected : une nouvelle ligne dans `health_syncs` dans les deux minutes, sans demande de confirmation.

- [ ] **Step 7 : Commit**

```bash
git add docs/raccord-apple-sante-reglage.md
git commit -m "docs: guide de réglage du raccord Apple Santé"
```

---

### Task 5 : Chiffres et signaux santé

**Files:**
- Create: `src/lib/domain/health.ts`
- Modify: `src/lib/domain/signals.ts`, `src/lib/domain/weeklyReview.ts`, `src/lib/format.ts`
- Modify: `api/_lib/schemas.ts`, `api/review.ts` (`describeSignal` seulement), `src/features/review/reviewText.ts` (`signalText` seulement)
- Test: `tests/domain/health.test.ts`, `tests/lib/format.test.ts`, `tests/domain/signals.test.ts`, `tests/domain/weeklyReview.test.ts`, `tests/api/review.test.ts`, `tests/features/review/WeeklyReviewPage.test.tsx`

Les nouvelles sortes de `Signal` et le champ `WeekStats.health` cassent la compilation de `schemas.ts`, `describeSignal` et `signalText` : ils sont mis à jour dans cette même tâche.

**Interfaces:**
- Consumes : `HealthMetric` (tâche 2).
- Produces (`health.ts`) :
  ```ts
  export const STEPS_TARGET = 8000, MIN_MEASURED_DAYS = 5, SLEEP_TARGET_HOURS = 7, SHORT_NIGHT_HOURS = 6,
    SHORT_NIGHTS = 3, BASELINE_DAYS = 28, BASELINE_MIN_VALUES = 14, RESTING_HR_RISE_BPM = 5,
    HRV_DROP_RATIO = 0.8, VO2MAX_DELTA_DAYS = 56, VO2MAX_TOLERANCE_DAYS = 7,
    SYNC_WAIT_MAX_HOURS = 48, SYNC_STOPPED_DAYS = 14
  export type HealthDay = { day: string; metric: HealthMetric; value: number }
  export type HealthNight = { night: string; asleepH: number }
  export type HealthWorkout = { kind: string; startedAt: string; durationS: number }
  export type HealthInput = { daily: HealthDay[]; nights: HealthNight[]; workouts: HealthWorkout[]; lastSyncAt: string | null }
  export type HealthStats = {
    steps: { averagePerDay: number | null; daysMeasured: number; daysAtTarget: number; target: number }
    sleep: { averageHours: number | null; nightsMeasured: number; shortNights: number }
    restingHr: { averageBpm: number | null; daysMeasured: number; baselineBpm: number | null }
    hrv: { averageMs: number | null; daysMeasured: number; baselineMs: number | null }
    vo2max: { last: number | null; delta8Weeks: number | null }
    workouts: { kind: string; count: number; minutes: number }[]
    missingDays: number
    lastSyncAt: string | null
  }
  /** `null` tant qu'aucune synchronisation n'a eu lieu. */
  export function healthStats(health: HealthInput, from: string, to: string): HealthStats | null
  export function healthSignals(health: HealthInput, from: string, to: string): Signal[]
  export type SyncState = 'never' | 'fresh' | 'waiting' | 'stale' | 'stopped'
  export function syncState(lastSyncAt: string | null, now: Date): SyncState
  export function daysSinceSync(lastSyncAt: string, now: Date): number
  ```
- Produces (`signals.ts`) : nouvelles sortes de `Signal` ;
  ```ts
  | { kind: 'low_steps'; detail: { averagePerDay: number; daysMeasured: number; target: number } }
  | { kind: 'short_sleep'; detail: { averageHours: number; nightsMeasured: number; shortNights: number } }
  | { kind: 'resting_hr_up'; detail: { averageBpm: number; baselineBpm: number } }
  | { kind: 'hrv_down'; detail: { averageMs: number; baselineMs: number } }
  ```
  `SignalInput.health?: HealthInput` ; `export const TRIGGER_SIGNALS: readonly SignalKind[] = ['stagnation', 'protein_deficit', 'low_adherence', 'weight_plateau']` ; `export const RECOVERY_SIGNALS: readonly SignalKind[] = ['short_sleep', 'resting_hr_up', 'hrv_down']`. `detectSignals` ajoute `healthSignals(health, addDays(today, -7), addDays(today, -1))` quand `health` est fourni.
- Produces (`weeklyReview.ts`) : `WeekStats.health: HealthStats | null`, rempli par `weekStats` pour la période du bilan ; `export function hasData(stats: WeekStats): boolean`.
- Produces (`format.ts`) : `formatCount(value: number): string` (entier arrondi, groupes de trois chiffres séparés par une espace insécable U+00A0) et `formatHours(hours: number): string` (« 6 h 40 »).

Règles que les signatures ne fixent pas :
- La période va de `from` à `to` inclus. Une moyenne ne porte que sur les jours mesurés. Arrondis : pas à l'entier, sommeil à 2 décimales, bpm, ms et médianes à 1 décimale, minutes d'activité à l'entier.
- Référence : médiane des valeurs du `from − 28` au `from − 1`, `null` sous 14 valeurs.
- `low_steps` exige au moins 5 jours mesurés. `resting_hr_up` et `hrv_down` exigent 5 jours mesurés dans la période et une référence. `short_sleep` : moyenne sous 7 h sur au moins 5 nuits, ou au moins 3 nuits sous 6 h.
- Forme cardio : `last` est la dernière valeur jusqu'au `to` ; `delta8Weeks` est l'écart avec la valeur la plus proche du jour de `last` moins 56 jours, à 7 jours près, sinon `null`.
- `missingDays` : jours de la période sans valeur `steps`.
- `hasData` : une séance prévue ou faite, un jour de protéines saisi, une pesée de la période, ou une mesure de la montre sur la période (pas, nuits ou activités).
- `syncState` : `never` sans synchronisation ; `fresh` si elle date du même jour de Paris que `now` ; sinon `waiting` sous 48 h, `stale` sous 14 jours, `stopped` au-delà. `daysSinceSync` : jours entiers écoulés.

- [ ] **Step 1 : Écrire les tests en échec**

Période du 14 au 20 décembre 2026, bilan du lundi 21 (comme dans les tests existants).
```ts
// tests/domain/health.test.ts
test('healthStats est nul tant qu aucune synchronisation n a eu lieu', ...)
test('moyenne des pas sur les seuls jours mesurés', ...)
  // 9000, 7000, 8000, 6000, 10000 du 14 au 18 → steps { averagePerDay: 8000, daysMeasured: 5,
  //   daysAtTarget: 3, target: 8000 }, missingDays 2
test('low_steps sous 8 000 pas de moyenne sur 5 jours mesurés', ...)
  // 8000 ×4 et 7995 → { kind: 'low_steps', detail: { averagePerDay: 7999, daysMeasured: 5, target: 8000 } }
test('pas de low_steps à 8 000 pas de moyenne', ...)
test('pas de low_steps avec 4 jours mesurés', ...)  // 5000 ×4
test('la journée en cours est ignorée', ...)  // une valeur le 21 ne change pas daysMeasured
test('short_sleep : moyenne sous 7 h sur 5 nuits', ...)
  // 6.9 ×5 → { averageHours: 6.9, nightsMeasured: 5, shortNights: 0 }
test('short_sleep : 3 nuits sous 6 h suffisent', ...)
  // 5.5, 5.9, 5.8 → { averageHours: 5.73, nightsMeasured: 3, shortNights: 3 }
test('pas de short_sleep avec 7 h de moyenne et 2 nuits sous 6 h', ...)  // 5.5, 5.5, 8, 8, 8, 7.5, 6.5
test('resting_hr_up à 5 bpm au-dessus de la référence', ...)
  // 56 ×14 du 30/11 au 13/12, 61 ×5 du 14 au 18 → { averageBpm: 61, baselineBpm: 56 }
test('pas de resting_hr_up à 4,9 bpm au-dessus', ...)  // 60.9 ×5
test('pas de référence sous 14 valeurs', ...)  // 56 ×13 → baselineBpm null, aucun signal
test('la référence est une médiane', ...)  // 56 ×13 et 90 → baselineBpm 56
test('hrv_down à 20 % sous la référence', ...)  // 50 ×14, 40 ×5 → { averageMs: 40, baselineMs: 50 }
test('pas de hrv_down à 19 % sous la référence', ...)  // 40.5 ×5
test('forme cardio : écart avec la valeur d il y a 8 semaines', ...)
  // 40.4 le 24/10, 41.2 le 19/12 → { last: 41.2, delta8Weeks: 0.8 }
test('forme cardio sans valeur 8 semaines plus tôt : écart nul', ...)
test('activités de la semaine groupées par type', ...)
  // 'Outdoor Walk' 2820 s et 2880 s dans la période, une troisième le 12/12
  //   → [{ kind: 'Outdoor Walk', count: 2, minutes: 95 }]
test('état de la synchronisation', ...)  // now = 2026-12-21T09:00:00Z
  // null → 'never' ; '2026-12-21T05:12:00Z' → 'fresh' ; '2026-12-20T19:00:00Z' → 'waiting' ;
  // '2026-12-19T08:00:00Z' → 'stale' et daysSinceSync 2 ; '2026-12-06T08:00:00Z' → 'stopped'
test('une synchronisation à 0 h 10 heure de Paris compte pour le jour même', ...)
  // '2026-12-20T23:10:00Z' → 'fresh'
// tests/lib/format.test.ts
test('formatCount groupe les milliers', ...)
  // 7450 → '7 450' ; 7449.6 → '7 450' ; 8000 → '8 000' ; 950 → '950'
test('formatHours écrit heures et minutes', ...)  // 6.6667 → '6 h 40' ; 7 → '7 h 00' ; 95 / 60 → '1 h 35'
// tests/domain/signals.test.ts
test('detectSignals ajoute les signaux santé de la période du bilan', ...)
  // 5000 ×5 du 14 au 18 → contient { kind: 'low_steps', detail: { averagePerDay: 5000, daysMeasured: 5, target: 8000 } }
// tests/domain/weeklyReview.test.ts
test('weekStats transmet les chiffres de la montre pour la période', ...)
test('weekStats.health est nul sans synchronisation', ...)
test('hasData : des mesures de la montre seules suffisent', ...)
test('hasData : une semaine vide n en a pas', ...)
// tests/api/review.test.ts
test('un signal santé est décrit au modèle avec ses chiffres', ...)
  // stagnation et short_sleep (5.73, 3, 3) → le message contient
  // 'Sommeil court : 5,7 h par nuit en moyenne sur 3 nuits, dont 3 sous 6 h.'
test('un résumé santé hors bornes est refusé', ...)  // steps.averagePerDay 1 000 000 → 400
// tests/features/review/WeeklyReviewPage.test.tsx
test('les signaux santé rejoignent les points d attention', ...)
  // short_sleep (5.73, 3, 3) → 'Sommeil : 5 h 44 par nuit en moyenne, 3 nuits sous 6 h'
```
Ajouter `health: null` aux `WeekStats` littéraux des tests existants.

- [ ] **Step 2 : Lancer les tests et vérifier l'échec**

Run : `npx vitest run tests/domain tests/lib tests/api/review.test.ts tests/features/review/WeeklyReviewPage.test.tsx`
Expected : FAIL sur les nouveaux tests.

- [ ] **Step 3 : Implémenter `format.ts`, `health.ts`, puis `signals.ts` et `weeklyReview.ts`**

`health.ts` n'importe de `signals.ts` que le type `Signal` (`import type`) : pas de cycle à l'exécution.

- [ ] **Step 4 : Propager les nouvelles sortes**

`api/_lib/schemas.ts` : les quatre signaux dans `SignalSchema`, et `health: HealthStatsSchema.nullable()` dans `WeekStatsSchema`. Bornes : pas de 0 à 100 000, nuits de 0 à 24 h, bpm de 20 à 250, ms de 0 à 500, VO2 max de 5 à 100, compteurs de jours de 0 à 7, 20 activités au plus, `lastSyncAt` en `z.iso.datetime({ offset: true })` ou `null`.
`describeSignal` (`api/review.ts`), texte exact :
- `Pas sous l’objectif : ${fr(averagePerDay, 0)} par jour en moyenne sur ${daysMeasured} jours mesurés, pour un objectif de ${target}.`
- `Sommeil court : ${fr(averageHours, 1)} h par nuit en moyenne sur ${nightsMeasured} nuits, dont ${shortNights} sous 6 h.`
- `Fréquence cardiaque au repos en hausse : ${fr(averageBpm, 0)} bpm en moyenne, contre ${fr(baselineBpm, 0)} sur les quatre semaines précédentes.`
- `Variabilité cardiaque en baisse : ${fr(averageMs, 0)} ms en moyenne, contre ${fr(baselineMs, 0)} sur les quatre semaines précédentes.`

`signalText` (`reviewText.ts`), texte exact :
- `Pas : ${formatCount(averagePerDay)} par jour en moyenne, sous l’objectif de ${formatCount(target)}`
- `Sommeil : ${formatHours(averageHours)} par nuit en moyenne, ${shortNights} nuits sous 6 h`
- `Fréquence cardiaque au repos : ${formatNumber(averageBpm, 0)} bpm, contre ${formatNumber(baselineBpm, 0)} d’habitude`
- `Variabilité cardiaque : ${formatNumber(averageMs, 0)} ms, contre ${formatNumber(baselineMs, 0)} d’habitude`

- [ ] **Step 5 : Lancer les tests et vérifier le succès**

Run : `npm test`, puis `npx tsc -b` et `npm run lint`
Expected : suite au vert, code de sortie 0, aucune erreur.

- [ ] **Step 6 : Commit**

```bash
git add src/lib api/_lib/schemas.ts api/review.ts src/features/review/reviewText.ts tests
git commit -m "feat: chiffres et signaux santé"
```

---

### Task 6 : Bilan côté serveur — commentaire, propositions liées aux signaux, récupération

**Files:**
- Create: `api/_lib/commentary.ts`
- Modify: `api/_lib/guards.ts`, `api/_lib/reviewStore.ts`, `api/_lib/schemas.ts`, `api/review.ts`
- Test: `tests/api/commentary.test.ts`, `tests/api/guards.test.ts`, `tests/api/review.test.ts`

**Interfaces:**
- Consumes : `TRIGGER_SIGNALS`, `RECOVERY_SIGNALS`, `hasData`, `WeekStats.health` (tâche 5), `containsMedicalAdvice` (`guards.ts`), `DiscardedProposal` (`reviewStore.ts`).
- Produces :
  ```ts
  // api/_lib/commentary.ts
  export const COMMENTARY_MAX_SENTENCES = 4
  export const COMMENTARY_MAX_LENGTH = 300
  export type SentenceVerdict =
    | { ok: true } | { ok: false; reason: 'too_long' | 'medical_advice' | 'calories' | 'no_figure' }
  export function checkSentence(sentence: string): SentenceVerdict
  /** Garde au plus 4 phrases valides ; le reste part au journal, motif `commentary:<raison>` ou `commentary:over_limit`. */
  export function keepCommentary(sentences: unknown): { kept: string[]; discarded: DiscardedProposal[] }
  // api/_lib/guards.ts
  /** Tant que la récupération est mauvaise, aucune hausse de charge ni de volume. */
  export function recoveryGuard(proposal: Proposal, context: GuardContext, signals: Signal[]): GuardResult
  ```
  `ReviewOutputSchema` devient `{ commentary: string[] (4 au plus), proposals: Proposal[] (5 au plus) }`. `ReviewRecord` et `NewReview` gagnent `commentary: string[]`. `/api/review` répond `{ review, proposals, commentary }`.

- [ ] **Step 1 : Écrire les tests en échec**

```ts
// tests/api/commentary.test.ts
test('une phrase chiffrée passe', ...)  // 'Vos pas ont reculé de 9 100 à 7 450 par jour.'
test('une phrase sans chiffre est écartée', ...)  // 'Pensez à bien dormir.' → no_figure
test('une phrase médicale est écartée', ...)  // 'Prenez 400 mg d’ibuprofène avant la séance.' → medical_advice
test('une phrase sur les calories est écartée', ...)
  // 'Vous avez dépensé 2 300 kcal mardi.' et 'Vos calories brûlées ont doublé en 2 semaines.' → calories
test('une phrase de plus de 300 caractères est écartée', ...)  // too_long
test('au plus 4 phrases sont gardées', ...)  // 5 phrases valides → 4 gardées, la 5e en commentary:over_limit
// tests/api/guards.test.ts
test('une hausse de charge est écartée quand la récupération est mauvaise', ...)
  // load 42 kg (dernière charge 40) avec short_sleep → { ok: false, reason: 'poor_recovery' }
test('une baisse de charge passe malgré une mauvaise récupération', ...)  // 36 kg → { ok: true }
test('une hausse de volume est écartée quand la récupération est mauvaise', ...)  // 4 × 12 au lieu de 4 × 10, resting_hr_up
test('sans signal de récupération, une hausse de charge passe', ...)
test('la cible de protéines n est pas concernée', ...)
// tests/api/review.test.ts
test('sans signal d entraînement, le modèle rédige le commentaire et toute proposition est écartée', ...)
  // signals [low_steps], réponse { commentary: ['Vos pas ont reculé de 9 100 à 7 450 par jour.'], proposals: [deload] }
  // → proposals [], commentary [cette phrase] ; saveReview reçoit discarded avec { proposal: deload, reason: 'no_trigger_signal' }
test('une semaine sans aucune donnée n appelle pas le modèle', ...)
  // remplace 'sans signal, aucun appel au modèle et aucune proposition' ; corps { review: null, proposals: [], commentary: [] }
test('le commentaire est filtré avant d être enregistré', ...)
  // ['Pensez à bien dormir.', 'Deux nuits sous 6 h cette semaine.'] → commentary enregistré
  // ['Deux nuits sous 6 h cette semaine.'], discarded contient { proposal: 'Pensez à bien dormir.', reason: 'commentary:no_figure' }
test('une hausse de charge est écartée quand la récupération est mauvaise', ...)
  // signals [stagnation, short_sleep], proposition load 42 → discarded 'poor_recovery'
test('un bilan déjà établi renvoie son commentaire sans appeler le modèle', ...)
test('les chiffres de la montre figurent dans le message au modèle', ...)
  // health.steps.averagePerDay 7450, restingHr 61 / 56 → le message contient 'Pas : 7450 par jour en moyenne'
  // et 'Fréquence cardiaque au repos : 61 bpm (référence 56)'
```
Ajouter `commentary: []` aux réponses de modèle des tests existants, et `commentary` aux bilans du store en mémoire.

- [ ] **Step 2 : Lancer les tests et vérifier l'échec**

Run : `npx vitest run tests/api/commentary.test.ts tests/api/guards.test.ts tests/api/review.test.ts`
Expected : FAIL sur les nouveaux tests.

- [ ] **Step 3 : Implémenter `commentary.ts` et `recoveryGuard`**

Ordre des vérifications d'une phrase : longueur, médical (`containsMedicalAdvice`), calories (`/calori|kcal|\bkj\b/` sur le texte normalisé), chiffre (`/\d/`). Une hausse de charge, c'est `loadKg` supérieur à `lastLoadKg` ; une hausse de volume, c'est `sets × reps` supérieur à `targetSets × targetReps`.

- [ ] **Step 4 : Adapter `reviewStore.ts`, `schemas.ts` et `api/review.ts`**

- **`reviewStore.ts` :** `findReview` lit `commentary` ; `saveReview` l'écrit.
- **`systemPrompt(guard, history, signals)` :** `RULES` gagne les consignes du commentaire, et le prompt ajoute deux lignes selon les signaux.
  - Consignes du commentaire : deux à quatre phrases ; chacune cite au moins un chiffre fourni ; elles relient entraînement, protéines, poids et montre ; jamais de calories ; aucune conclusion médicale, une fréquence cardiaque au repos en hausse ou une variabilité en baisse se lisant seulement comme une récupération moins bonne ; des données incomplètes se signalent, elles ne s'interprètent pas.
  - Sans signal de `TRIGGER_SIGNALS` : « Aucun signal d’entraînement ni de nutrition cette semaine : ne proposez aucun ajustement, rédigez seulement le commentaire. »
  - Avec un signal de `RECOVERY_SIGNALS` : « Récupération moins bonne cette semaine : aucune hausse de charge ni de volume. »
- **`describeWeek` :** il ajoute les lignes de la montre quand `summary.health` existe. Préfixes exacts : `- Pas : ${fr(avg, 0)} par jour en moyenne sur ${n} jours mesurés (objectif ${target}).`, `- Fréquence cardiaque au repos : ${fr(avg, 0)} bpm (référence ${fr(base, 0)}).` ; même forme pour le sommeil, la variabilité, la forme cardio, les activités (`type × nombre (minutes min)`) et `- Jours sans données de la montre : ${missingDays} sur 7.` Une valeur nulle s'écrit « non mesuré ».
- **`sortProposals` :** il reçoit `signals`. Sans signal de `TRIGGER_SIGNALS`, toute proposition part au journal avec le motif `no_trigger_signal`. Sinon, `recoveryGuard` passe après `applyGuards`.
- **Commentaire :** `keepCommentary(output.commentary)` ; ses écarts rejoignent `discarded`.
- **`POST` :** `if (signals.length === 0)` devient `if (!hasData(summary))`, avec la réponse `{ review: null, proposals: [], commentary: [] }`. Un bilan déjà établi renvoie son `commentary`.

- [ ] **Step 5 : Lancer les tests et vérifier le succès**

Run : `npm test`, puis `npx tsc -b` et `npm run lint`
Expected : suite au vert, code de sortie 0, aucune erreur.

- [ ] **Step 6 : Commit**

```bash
git add api tests/api
git commit -m "feat: commentaire hebdomadaire et garde-fou de récupération"
```

---

### Task 7 : Bilan côté app — lecture, attente de la synchronisation, affichage

**Files:**
- Modify: `src/features/review/reviewApi.ts`, `src/features/review/useWeeklyReview.ts`, `src/features/review/WeeklyReviewPage.tsx`, `src/features/review/reviewText.ts`
- Test: `tests/features/review/useWeeklyReview.test.ts`, `tests/features/review/WeeklyReviewPage.test.tsx`

**Interfaces:**
- Consumes : `HealthInput`, `syncState`, `daysSinceSync`, `MIN_MEASURED_DAYS`, `hasData`, `formatCount`, `formatHours` (tâche 5) ; la réponse `{ review, proposals, commentary }` (tâche 6) ; les tables santé (tâche 1).
- Produces :
  ```ts
  // reviewApi.ts
  export const HEALTH_LOOKBACK_DAYS = 63
  /** Remplace hasReview : `null` si le bilan de la semaine n'est pas établi. */
  export function fetchReview(weekOf: string): Promise<{ commentary: string[] } | null>
  export function requestReview(body: { signals: Signal[]; summary: WeekStats }):
    Promise<{ proposals: ReviewProposal[]; commentary: string[] }>
  // useWeeklyReview.ts : ReviewState gagne
  commentary: string[]
  sync: SyncState
  /** Vrai quand le bilan attend la synchronisation du jour. */
  waitingForSync: boolean
  /** Établit le bilan sans attendre la montre. */
  establishNow(): void
  // reviewText.ts
  export function workoutLabel(kind: string): string
  ```
  `fetchReviewData` remplit `data.health` : `health_daily`, `health_sleep` et `health_workouts` des 63 derniers jours, et `lastSyncAt` de la dernière ligne de `health_syncs` dont `days > 0`.

- [ ] **Step 1 : Écrire les tests en échec**

Dans les mocks, `hasReview` devient `fetchReview`.
```ts
// tests/features/review/useWeeklyReview.test.ts
test('sans signal mais avec des données, le bilan est demandé pour le commentaire', ...)
  // remplace 'sans signal, aucun bilan n est demandé' : des protéines saisies et aucun signal → requestReview appelé une fois
test('le bilan attend la synchronisation du jour', ...)
  // lastSyncAt '2026-12-20T19:00:00Z' → waitingForSync true, requestReview non appelé
test('établir sans attendre lance la demande', ...)  // act(establishNow) → requestReview appelé une fois
test('après 48 h sans envoi, le bilan n attend plus', ...)  // lastSyncAt '2026-12-19T08:00:00Z' → requestReview appelé
test('le commentaire reçu est exposé', ...)
test('un bilan déjà établi réaffiche son commentaire sans nouvelle demande', ...)
  // fetchReview → { commentary: ['Deux nuits sous 6 h cette semaine.'] }
// tests/features/review/WeeklyReviewPage.test.tsx
test('affiche les chiffres de la montre', ...)  // textes exacts :
  // 'Pas : 7 450 par jour (objectif 8 000) · 3 jours sur 5 au-dessus'
  // 'Sommeil : 6 h 40 par nuit · 2 nuits sous 6 h'
  // 'Fréquence cardiaque au repos : 61 bpm (d’habitude 56)'
  // 'Variabilité cardiaque : 38 ms (d’habitude 45)'
  // 'Forme cardio : 41,2 (+0,8 en 8 semaines)'
  // 'Activités de la montre : marche × 2 (1 h 35)'
  // 'Montre synchronisée le 21/12 à 06:12'  (lastSyncAt '2026-12-21T05:12:00Z')
test('signale les données incomplètes', ...)  // 3 jours mesurés → 'Pas : données incomplètes (3 jours mesurés)'
test('affiche la lecture de la semaine', ...)  // titre 'Lecture de la semaine' et la phrase
test('pendant l attente, propose d établir le bilan sans attendre', ...)
  // statut 'En attente de la synchronisation de la montre…', bouton 'Établir le bilan sans attendre' → establishNow
test('avertit quand la montre n a rien envoyé depuis 2 jours', ...)  // sync 'stale' → alerte 'La montre n’a rien envoyé depuis 2 jours.'
test('une montre arrêtée depuis 15 jours ne laisse qu une ligne discrète', ...)
  // sync 'stopped', lastSyncAt '2026-12-06T08:00:00Z' → 'Montre : aucun envoi depuis le 06/12.', aucune ligne 'Pas :'
test('sans synchronisation, aucune ligne de la montre', ...)  // health null → aucun texte 'Montre'
```

- [ ] **Step 2 : Lancer les tests et vérifier l'échec**

Run : `npx vitest run tests/features/review`
Expected : FAIL sur les nouveaux tests.

- [ ] **Step 3 : Implémenter `reviewApi.ts` et `useWeeklyReview.ts`**

Ordre dans `load()` : état initial du plan IA (`firstReviewDay`), puis `fetchReview(weekOf)`. Un bilan déjà établi expose son commentaire et s'arrête là. Ensuite, `hasData(figures)` faux arrête tout. Si `syncState(lastSyncAt, date)` vaut `waiting` et que `establishNow` n'a pas été appelé, `waitingForSync` passe à vrai et le chargement s'arrête. Sinon, `requestReview`. `establishNow` relance le chargement en levant l'attente. L'historique importé ne compte pas dans `firstReviewDay` : sa liste de dates ne change pas.

- [ ] **Step 4 : Implémenter l'affichage**

- **`WeekFigures` :** une ligne par mesure, dans l'ordre de l'esquisse du §8 de la conception, texte exact comme dans les tests. Sous `MIN_MEASURED_DAYS` jours mesurés, la ligne d'une mesure devient « données incomplètes (N jours mesurés) ». Sans aucune donnée sur la période, seul l'état de la synchronisation reste.
- **État de la synchronisation :** `stale` donne une alerte `notice notice--warn`, `stopped` une ligne `muted`. La date se lit à l'heure de Paris.
- **« Lecture de la semaine » :** une section placée juste après les chiffres, avec un paragraphe par phrase.
- **Attente :** un statut et le bouton « Établir le bilan sans attendre », à la place de « Analyse de la semaine en cours… ».
- **`workoutLabel` :** `Outdoor Walk`, `Indoor Walk` et `Walking` deviennent « marche » ; `Outdoor Cycle`, `Indoor Cycle` et `Cycling`, « vélo » ; `Outdoor Run` et `Running`, « course » ; `Traditional Strength Training` et `Functional Strength Training`, « musculation ». Tout autre type garde son nom.

- [ ] **Step 5 : Lancer les tests et vérifier le succès**

Run : `npm test`, puis `npx tsc -b`, `npm run lint` et `npm run build`
Expected : suite au vert, code de sortie 0, aucune erreur, build réussi.

- [ ] **Step 6 : Commit**

```bash
git add src/features/review tests/features/review
git commit -m "feat: la montre dans le bilan hebdomadaire"
```

---

### Task 8 : Spec, mise en ligne et suivi de l'essai

**Files:**
- Modify: `docs/superpowers/specs/2026-11-16-app-suivi-sport-design.md` (§3)

- [ ] **Step 1 : Mettre à jour le §3 de la spec d'origine**

La ligne « Pas de synchronisation avec Apple Santé » devient : « ~~Pas de synchronisation avec Apple Santé~~ — *révisé le 29 novembre 2026 : Brayan veut les données de son Apple Watch dans le bilan ; voir `docs/superpowers/specs/2026-11-29-raccord-apple-sante-design.md`.* »

- [ ] **Step 2 : Vérification complète**

Run : `npm test`, `npx tsc -b`, `npm run lint`, `npm run build`, puis `grep -rE "HEALTH_INGEST_TOKEN|SUPABASE_SECRET_KEY|sb_secret|ANTHROPIC" dist`
Expected : suite au vert, code de sortie 0, aucune erreur, build réussi, aucune occurrence.

- [ ] **Step 3 : Commit**

```bash
git add docs/superpowers/specs/2026-11-16-app-suivi-sport-design.md
git commit -m "docs: la spec intègre le raccord Apple Santé"
```

- [ ] **Step 4 : Déployer, avec l'accord explicite de Brayan**

Run : `npx vercel@latest deploy --prod`
Expected : déploiement réussi. Sur son iPhone, Brayan ouvre le bilan : les lignes de la montre et la date de synchronisation s'affichent. Le commentaire demande `ANTHROPIC_API_KEY` dans Vercel.

- [ ] **Step 5 : Fin de l'essai**

Avant la fin des 7 jours d'essai, rappeler à Brayan la décision d'achat : 7,99 €/an ou 29,99 € à vie. Sans achat, les envois s'arrêtent et le bilan le signale. Constater au fil des semaines que Supabase ne se met plus en pause.
