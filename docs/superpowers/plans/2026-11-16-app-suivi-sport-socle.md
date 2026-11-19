# Socle app de suivi — Plan d'implémentation

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Execution mode chosen: **native** — implement every task in session, then one fresh reviewer on the whole branch at the end. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Construire l'application web de suivi musculation et alimentation, utilisable au quotidien, sans la couche IA.

**Architecture :** Front React/Vite déployé sur Vercel, données dans Supabase Postgres avec RLS, authentification Supabase par lien magique. Toute la logique de calcul (tendances, agrégats, règle de progression) vit dans des fonctions pures sans dépendance à la base, ce qui la rend testable isolément et réutilisable par le moteur de signaux du plan suivant.

**Tech Stack :** React 18, TypeScript, Vite, Supabase (Postgres + Auth), Vercel, Vitest, React Testing Library.

**Spec :** `docs/superpowers/specs/2026-11-16-app-suivi-sport-design.md`

## Global Constraints

- Application mono-utilisateur. L'inscription publique est désactivée dans Supabase ; le compte unique est créé manuellement.
- RLS activée sur **toutes** les tables, policy `auth.uid() = user_id`. Aucune table accessible sans authentification.
- Fuseau `Europe/Paris`. La semaine court du lundi au dimanche.
- Unités : kilogrammes et centimètres.
- Le poids s'affiche **toujours** en moyenne glissante sur 7 jours, jamais en point brut.
- Côté alimentation : protéines uniquement. Aucune calorie, aucun autre macronutriment.
- Online-only. L'enregistrement d'une série est optimiste : l'UI valide immédiatement, l'erreur réseau se rattrape après.
- Aucune clé d'API tierce dans le bundle client. Cette contrainte ne mord qu'au plan suivant, elle est posée ici.

## Review Focus

Cas que la spec implique sans qu'aucune tâche ne les exerce naturellement. Chaque ligne a son test rattaché à la tâche propriétaire.

- **Moins de 7 jours de données de poids** — la moyenne glissante doit retourner une valeur calculée sur les jours disponibles, jamais `NaN`. *(Tâche 3)*
- **Deux pesées le même jour** — la plus récente fait foi, l'ancienne est écrasée et non additionnée. *(Tâche 3)*
- **Séance ouverte un jour sans programme** — vendredi, samedi, dimanche : l'écran affiche un état de repos, il ne plante pas et ne propose pas un jour au hasard. *(Tâche 4)*
- **Charge ou répétitions à zéro ou négatives** — refusées à la saisie avec un message, jamais écrites en base. *(Tâche 4)*
- **Saisie à cheval sur minuit le dimanche** — une série enregistrée le dimanche à 23h50 heure de Paris appartient à la semaine qui se termine, pas à la suivante. *(Tâche 3)*

---

## Structure des fichiers

| Fichier | Responsabilité |
|---|---|
| `supabase/migrations/0001_schema.sql` | Tables, contraintes, index |
| `supabase/migrations/0002_rls.sql` | Activation RLS et policies |
| `supabase/migrations/0003_seed.sql` | Catalogue d'exercices et programme v1 |
| `src/lib/supabase.ts` | Client Supabase navigateur |
| `src/lib/domain/week.ts` | Bornes de semaine, appartenance d'une date à une semaine |
| `src/lib/domain/weight.ts` | Moyenne glissante, pente de tendance |
| `src/lib/domain/protein.ts` | Total quotidien, cible atteinte |
| `src/lib/domain/progression.ts` | Règle de charge suivante |
| `src/features/auth/LoginPage.tsx` | Écran de connexion par lien magique |
| `src/features/auth/useSession.ts` | État de session, garde de route |
| `src/features/session/SessionPage.tsx` | Séance du jour |
| `src/features/session/SetRow.tsx` | Saisie d'une série |
| `src/features/session/useSessionLog.ts` | Lecture/écriture optimiste des séries |
| `src/features/nutrition/NutritionPage.tsx` | Saisie protéines |
| `src/features/measurements/MeasurementsPage.tsx` | Saisie et tendances |
| `src/features/measurements/TrendChart.tsx` | Courbe de moyenne glissante |

Le dossier `src/lib/domain/` ne dépend ni de React ni de Supabase. C'est la règle structurante du projet.

---

### Task 1 : Schéma, RLS et données de départ

**Files:**
- Create: `supabase/migrations/0001_schema.sql`
- Create: `supabase/migrations/0002_rls.sql`
- Create: `supabase/migrations/0003_seed.sql`
- Create: `src/lib/supabase.ts`

**Interfaces:**
- Produces: les tables `profile`, `exercises`, `program_versions`, `program_days`, `program_exercises`, `sessions`, `session_sets`, `nutrition_days`, `measurements`, `proposals`, `chat_messages`, chacune avec une colonne `user_id uuid not null references auth.users(id)`. Client exporté : `supabase`.

- [ ] **Step 1 : Écrire `0001_schema.sql`**

Les onze tables de la section 8 de la spec. Contraintes à poser explicitement :
`session_sets.load_kg numeric check (load_kg > 0)`, `session_sets.reps int check (reps > 0)`, `measurements` unique sur `(user_id, measured_on)`, `nutrition_days` unique sur `(user_id, day)`, `sessions.status` en enum `('done','partial','skipped')`.

- [ ] **Step 2 : Écrire `0002_rls.sql`**

`alter table ... enable row level security` sur les onze tables, puis une policy `for all using (auth.uid() = user_id) with check (auth.uid() = user_id)` sur chacune.

- [ ] **Step 3 : Appliquer les migrations**

Run : `supabase db push` (ou l'outil MCP `apply_migration`)
Expected : les onze tables apparaissent dans `list_tables`.

- [ ] **Step 4 : Vérifier la sécurité**

Run : l'outil MCP Supabase `get_advisors` sur la catégorie sécurité.
Expected : aucun avertissement de type « RLS disabled » ni « policy allows public access ».

- [ ] **Step 5 : Écrire `0003_seed.sql`**

Le catalogue d'exercices et le programme 4 jours en version 1, repris de `programme-muscu-4j.md` : lundi bas du corps A, mardi haut poussée, mercredi bas B, jeudi haut tirage. Chaque exercice porte son nom français, son groupe musculaire, son matériel, et la liste de ses alternatives.

- [ ] **Step 6 : Créer `src/lib/supabase.ts`**

`export const supabase = createClient<Database>(url, anonKey)`, les deux valeurs lues depuis `import.meta.env`.

- [ ] **Step 7 : Commit**

```bash
git add supabase/ src/lib/supabase.ts
git commit -m "feat: schéma Supabase, RLS et programme initial"
```

---

### Task 2 : Authentification par lien magique

**Files:**
- Create: `src/features/auth/LoginPage.tsx`
- Create: `src/features/auth/useSession.ts`
- Test: `tests/features/auth/useSession.test.ts`
- Modify: `src/App.tsx`

**Interfaces:**
- Consumes: `supabase` (Tâche 1)
- Produces: `useSession(): { session: Session | null; loading: boolean }`

- [ ] **Step 1 : Écrire le test en échec**

```ts
test('useSession renvoie loading=true avant résolution', ...)
test('useSession expose la session une fois résolue', ...)
test('useSession repasse session à null après signOut', ...)
```

- [ ] **Step 2 : Lancer le test et vérifier l'échec**

Run : `npx vitest run tests/features/auth/useSession.test.ts`
Expected : FAIL, module introuvable.

- [ ] **Step 3 : Implémenter `useSession()` dans `src/features/auth/useSession.ts`**

S'abonner à `supabase.auth.onAuthStateChange` et se désabonner au démontage.

- [ ] **Step 4 : Lancer le test et vérifier le succès**

Run : `npx vitest run tests/features/auth/useSession.test.ts`
Expected : PASS

- [ ] **Step 5 : Implémenter `LoginPage` et la garde dans `App.tsx`**

Champ e-mail, `supabase.auth.signInWithOtp`, message de confirmation. `App` affiche `LoginPage` quand `session` est nulle.

- [ ] **Step 6 : Désactiver l'inscription publique**

Dans les réglages d'authentification Supabase, couper les inscriptions ouvertes et créer le compte unique à la main.
Expected : une tentative de connexion avec une autre adresse ne crée aucun utilisateur.

- [ ] **Step 7 : Commit**

```bash
git add src/features/auth src/App.tsx tests/features/auth
git commit -m "feat: authentification par lien magique, compte unique"
```

---

### Task 3 : Fonctions de domaine

**Files:**
- Create: `src/lib/domain/week.ts`
- Create: `src/lib/domain/weight.ts`
- Create: `src/lib/domain/protein.ts`
- Create: `src/lib/domain/progression.ts`
- Test: `tests/domain/week.test.ts`, `weight.test.ts`, `protein.test.ts`, `progression.test.ts`

**Interfaces:**
- Produces:
  - `weekBounds(d: Date): { start: Date; end: Date }` — lundi 00:00 à dimanche 23:59:59, heure de Paris
  - `movingAverage(points: { day: string; value: number }[], windowDays: number): { day: string; value: number }[]`
  - `weightTrend(points: { day: string; value: number }[], overWeeks: number): number` — kg par semaine, négatif en perte
  - `dailyProtein(entries: { grams: number }[]): number`
  - `isTargetMet(total: number, target: number): boolean`
  - `nextLoad(history: { load: number; allRepsCompleted: boolean }[], increment: number): number | null` — `null` si aucune augmentation n'est justifiée

- [ ] **Step 1 : Écrire les tests en échec**

```ts
// week.test.ts
test('dimanche 23h50 Paris appartient à la semaine qui se termine', ...)
test('lundi 00h05 Paris ouvre une nouvelle semaine', ...)

// weight.test.ts
test('movingAverage sur 3 jours de données et une fenêtre de 7 calcule sur les jours disponibles', ...)
test('movingAverage ne renvoie jamais NaN sur une série non vide', ...)
test('deux valeurs au même jour : la dernière écrase la précédente', ...)
test('weightTrend renvoie une pente négative sur une série décroissante', ...)

// protein.test.ts
test('dailyProtein additionne les entrées du jour', ...)
test('isTargetMet est vrai à la cible exacte', ...)

// progression.test.ts
test('nextLoad propose +2.5 après trois séances toutes reps validées', ...)
test('nextLoad renvoie null si la dernière séance est incomplète', ...)
test('nextLoad renvoie null avec moins de trois séances d historique', ...)
```

- [ ] **Step 2 : Lancer les tests et vérifier l'échec**

Run : `npx vitest run tests/domain`
Expected : FAIL sur les quatre fichiers.

- [ ] **Step 3 : Implémenter les quatre modules**

Aucune dépendance à React ni à Supabase. Pour les bornes de semaine et le fuseau, utiliser `date-fns-tz` plutôt que de manipuler les décalages à la main.

- [ ] **Step 4 : Lancer les tests et vérifier le succès**

Run : `npx vitest run tests/domain`
Expected : PASS

- [ ] **Step 5 : Commit**

```bash
git add src/lib/domain tests/domain
git commit -m "feat: fonctions de domaine, calculs purs et testés"
```

---

### Task 4 : Mode séance

**Files:**
- Create: `src/features/session/SessionPage.tsx`
- Create: `src/features/session/SetRow.tsx`
- Create: `src/features/session/useSessionLog.ts`
- Test: `tests/features/session/SessionPage.test.tsx`, `useSessionLog.test.ts`

**Interfaces:**
- Consumes: `supabase`, `nextLoad` (Tâche 3)
- Produces: `useSessionLog(date: Date): { day: ProgramDay | null; sets: SessionSet[]; logSet(input: SetInput): Promise<void> }`

- [ ] **Step 1 : Écrire les tests en échec**

```tsx
test('affiche les exercices du jour de programme correspondant', ...)
test('affiche un état de repos un vendredi, sans planter', ...)
test('affiche la charge de la dernière séance pour chaque exercice', ...)
test('refuse une charge nulle ou négative et n appelle pas logSet', ...)
test('refuse zéro répétition et n appelle pas logSet', ...)
test('logSet ajoute la série à l état local avant la réponse réseau', ...)
test('une erreur réseau laisse la série visible et signale l échec', ...)
```

- [ ] **Step 2 : Lancer les tests et vérifier l'échec**

Run : `npx vitest run tests/features/session`
Expected : FAIL

- [ ] **Step 3 : Implémenter `useSessionLog` puis les composants**

`logSet` insère dans l'état local d'abord, puis écrit en base ; en cas d'échec, la série reste affichée avec un indicateur de non-synchronisation. Un jour sans entrée dans `program_days` donne `day = null`.

- [ ] **Step 4 : Lancer les tests et vérifier le succès**

Run : `npx vitest run tests/features/session`
Expected : PASS

- [ ] **Step 5 : Commit**

```bash
git add src/features/session tests/features/session
git commit -m "feat: mode séance avec saisie optimiste des séries"
```

---

### Task 5 : Saisie des protéines

**Files:**
- Create: `src/features/nutrition/NutritionPage.tsx`
- Create: `src/features/nutrition/QuickMealButtons.tsx`
- Test: `tests/features/nutrition/NutritionPage.test.tsx`

**Interfaces:**
- Consumes: `supabase`, `dailyProtein`, `isTargetMet` (Tâche 3)
- Produces: aucune interface consommée par une autre tâche de ce plan.

- [ ] **Step 1 : Écrire les tests en échec**

```tsx
test('un clic sur un repas récurrent ajoute ses grammes au total du jour', ...)
test('le total et la cible du jour sont affichés', ...)
test('le bouton écart marque la journée sans modifier le total', ...)
test('la saisie libre en grammes est acceptée et additionnée', ...)
```

- [ ] **Step 2 : Lancer les tests et vérifier l'échec**

Run : `npx vitest run tests/features/nutrition`
Expected : FAIL

- [ ] **Step 3 : Implémenter les composants**

Les repas récurrents et leurs valeurs en grammes sont lus depuis `profile`, pas codés en dur : Brayan doit pouvoir les modifier. Le bouton d'écart écrit un drapeau sur `nutrition_days`, il n'estime rien.

- [ ] **Step 4 : Lancer les tests et vérifier le succès**

Run : `npx vitest run tests/features/nutrition`
Expected : PASS

- [ ] **Step 5 : Commit**

```bash
git add src/features/nutrition tests/features/nutrition
git commit -m "feat: suivi protéines avec repas récurrents"
```

---

### Task 6 : Mensurations et tendances

**Files:**
- Create: `src/features/measurements/MeasurementsPage.tsx`
- Create: `src/features/measurements/TrendChart.tsx`
- Test: `tests/features/measurements/MeasurementsPage.test.tsx`

**Interfaces:**
- Consumes: `supabase`, `movingAverage`, `weightTrend` (Tâche 3)

- [ ] **Step 1 : Écrire les tests en échec**

```tsx
test('la courbe affiche la moyenne glissante et non les points bruts', ...)
test('poids et tour de taille sont requis, les autres mesures optionnelles', ...)
test('une deuxième saisie le même jour remplace la première', ...)
test('moins de sept jours de données affiche quand même une courbe', ...)
```

- [ ] **Step 2 : Lancer les tests et vérifier l'échec**

Run : `npx vitest run tests/features/measurements`
Expected : FAIL

- [ ] **Step 3 : Implémenter les composants**

L'écriture utilise un upsert sur `(user_id, measured_on)`. `TrendChart` ne reçoit que des points déjà lissés : il ne fait aucun calcul.

- [ ] **Step 4 : Lancer les tests et vérifier le succès**

Run : `npx vitest run tests/features/measurements`
Expected : PASS

- [ ] **Step 5 : Déployer sur Vercel et vérifier sur iPhone**

Run : `vercel --prod`
Expected : le site s'ouvre dans Safari, s'ajoute à l'écran d'accueil, et la connexion par lien magique aboutit depuis le téléphone.

- [ ] **Step 6 : Commit**

```bash
git add src/features/measurements tests/features/measurements
git commit -m "feat: mensurations et courbes de tendance"
```

---

## Suite

Le plan suivant couvre les lots 4 et 5 de la spec : la fonction serverless qui relaie les appels à l'API Anthropic, le routage des modèles, le chat contextuel, le moteur de signaux et le versionnement du programme par propositions validées.
