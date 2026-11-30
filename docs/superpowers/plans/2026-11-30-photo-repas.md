# Protéines d'un repas en photo — plan de mise en œuvre

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal :** estimer les protéines d'un repas à partir d'une photo et de précisions facultatives, puis l'ajouter à la journée après confirmation de Brayan.

**Architecture :** une fonction Vercel `POST /api/meal-photo` envoie l'image (réduite sur le téléphone) et les précisions à Sonnet 5.5 par `callModel('expert', …)`, avec une sortie structurée que le code vérifie et met en forme (arrondis, fourchette cohérente, borne basse proposée). Rien n'est écrit en base côté serveur ; le client ajoute le repas confirmé par `addMeal` de `useNutritionDay`. Tâches 1 et 2 sur la branche `agent-expert` ; tâches 3 à 5 sur la refonte une fois commitée.

**Tech Stack :** TypeScript, Zod 4, `@anthropic-ai/sdk` (sortie structurée `zodOutputFormat`), Vitest 5 (environnement node pour `api/`, jsdom pour l'écran), React 18.

**Spec :** `docs/superpowers/specs/2026-11-30-photo-repas-design.md`

## Global Constraints

- Seulement les protéines : aucune calorie, aucun lipide, aucun glucide dans les réponses, les textes ni l'écran.
- Photos jamais gardées ni journalisées ; aucune écriture en base côté serveur.
- Modèle : palier `expert` de `api/_lib/anthropic.ts` (Sonnet 5.5, effort bas).
- Image ≤ 3 000 000 caractères en base64 (corps Vercel limité à 4,5 Mo) ; JPEG, PNG ou WebP ; précisions ≤ 300 caractères.
- Valeurs arrondies au gramme ; chiffre proposé = borne basse.
- Textes en français, vouvoiement.
- Imports relatifs en `.js` dans tout code chargé par `api/` (ESM natif chez Vercel).
- Pas de commit ni de mise en production sans la demande de Brayan.

## Review Focus

- Photo HEIC ou très grande (48 Mpx) de l'iPhone : le client la réencode toujours en JPEG ≤ 1 568 px (tâche 3, `fitWithin` et `shrinkPhoto`).
- Photo sans repas (capture d'écran, étiquette) : message clair, pas d'estimation (tâches 1 et 2).
- Détail incohérent avec la fourchette, ou valeurs absurdes : fourchette élargie ou sortie écartée (tâche 1).
- Réseau coupé pendant l'estimation : la feuille garde la photo et les précisions, et permet de réessayer (tâche 4).
- Double geste sur « Ajouter » : un seul repas ajouté (tâche 4).

---

### Task 1 : mise en forme et contrôles de l'estimation (serveur)

**Files :**
- Create : `api/_lib/mealPhoto.ts`
- Create : `src/features/nutrition/mealPhotoTypes.ts` (types partagés client et serveur)
- Modify : `api/_lib/expertise.ts` (exporter `PROTEIN_REFERENCES`, réutilisée dans `KNOWLEDGE`)
- Test : `tests/api/mealPhotoShape.test.ts`

**Interfaces :**
- Produces (`mealPhotoTypes.ts`) : `MealItem = { food: string; grams: number; proteinG: number }` ; `MealEstimate = { dish: string; items: MealItem[]; lowG: number; highG: number; suggestedG: number; unseen: string }` ; `MealPhotoAnswer = { estimate: MealEstimate } | { estimate: null; message: string }` ; `MealPhotoRequest = { image: string; mediaType: 'image/jpeg' | 'image/png' | 'image/webp'; note: string }`.
- Produces (`mealPhoto.ts`) : `MealPhotoRequestSchema` (Zod) ; `MealModelOutputSchema` (Zod : `isMeal`, `dish`, `items[{ food, grams, proteinG }]`, `lowG`, `highG`, `unseen`) ; `matchesMediaType(base64: string, mediaType: MealPhotoRequest['mediaType']): boolean` ; `shapeEstimate(output: unknown): { ok: true; answer: MealPhotoAnswer } | { ok: false; reason: string }` ; `NOT_A_MEAL = 'Je ne vois pas de repas sur cette photo.'`.

- [ ] **Step 1 : écrire les tests qui échouent**
  - `une estimation est arrondie au gramme, et le chiffre proposé est la borne basse` : `lowG 27.6, highG 37.2`, items `Reblochon 82.4 g / 16.3 g`, `Lardons végétaux 45 g / 7.6 g`, `Crozets 150 g / 7.4 g` → items `82/16`, `45/8`, `150/7`, `lowG 27`, `highG 38`, `suggestedG 27`.
  - `si le détail sort de la fourchette, elle s élargit pour le contenir` : `lowG 10, highG 20`, items de 12 + 13 g → `highG 25`, `lowG 10`.
  - `une photo sans repas donne un message, sans estimation` : `isMeal false` → `{ estimate: null, message: NOT_A_MEAL }`.
  - `test.each` des sorties écartées (`ok: false`) : grammes ≤ 0, aliment > 2 000 g, protéines < 0 ou > 300 g, `lowG > highG`, `highG > 300`, sortie hors schéma.
  - `une phrase sur les calories ou le médical est retirée de ce qui manque` : `unseen: 'Environ 900 kcal avec la crème.'` → `unseen: ''`.
  - `un nom de plat ou d aliment qui parle de calories écarte la sortie` : `dish: 'Gratin hypocalorique'` → `ok: false`.
  - `matchesMediaType reconnaît JPEG, PNG et WebP par leurs premiers octets` : base64 de `FF D8 FF E0…`, `89 50 4E 47 0D 0A 1A 0A…`, `RIFF????WEBP…` → vrai pour le bon type, faux pour les autres.
- [ ] **Step 2 : les lancer** — `npx vitest run tests/api/mealPhotoShape.test.ts` → échec « Cannot find module ».
- [ ] **Step 3 : écrire `api/_lib/mealPhoto.ts`** — bornes en constantes exportées (`MAX_IMAGE_BASE64 = 3_000_000`, `MAX_NOTE_LENGTH = 300`, `MAX_FOOD_GRAMS = 2000`, `MAX_PROTEIN_G = 300`) ; arrondis : aliments au plus proche, `lowG` vers le bas, `highG` vers le haut, puis élargissement à la somme des protéines arrondies ; textes contrôlés par `mentionsCalories` et `containsMedicalAdvice` de `guards.ts` ; nom du plat coupé à 80 caractères.
- [ ] **Step 4 : relancer** — mêmes tests verts ; `npx tsc -p tsconfig.api.json --noEmit` sans erreur.

### Task 2 : fonction `POST /api/meal-photo`

**Files :**
- Create : `api/meal-photo.ts`
- Test : `tests/api/mealPhoto.test.ts`

**Interfaces :**
- Consumes : tâche 1 ; `verifyRequest` (`auth.ts`) ; `callModel('expert', { system, messages, schema })` ; `codeOf` (`errors.ts`) ; `PROTEIN_REFERENCES`.
- Produces : `POST(request: Request): Promise<Response>` ; 200 `MealPhotoAnswer`, 400 `{ error: 'Requête invalide.' }`, 401 `{ error: 'Authentification requise.' }`, 502 `{ error: 'Estimation indisponible pour le moment.' }`.

- [ ] **Step 1 : écrire les tests qui échouent** (modèle simulé comme dans `tests/api/chat.test.ts`, jeton par `fakeSupabaseAuth`)
  - `401 sans jeton, sans appel au modèle`.
  - `test.each` 400 sans appel au modèle : image absente, image de plus de 3 000 000 caractères, type `image/gif`, octets PNG annoncés `image/jpeg`, précisions de 301 caractères.
  - `la photo et les précisions partent au palier expert, avec les repères de protéines` : palier `'expert'` ; premier bloc `{ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data } }` ; second bloc texte contenant `fromage, oignons, grosse quantité` ; `system` contient `PROTEIN_REFERENCES`.
  - `sans précision, le modèle le sait` : texte `Pas de précision.`
  - `une estimation est renvoyée mise en forme` : 200 et `suggestedG` égal à la borne basse.
  - `une photo sans repas renvoie le message` : 200 `{ estimate: null, message: NOT_A_MEAL }`.
  - `une sortie tronquée, refusée ou écartée répond 502` (`json: undefined` avec `stopReason` `max_tokens` puis `refusal` ; sortie hors bornes).
  - `un échec de l appel au modèle répond 502`.
  - `ni la photo ni les précisions n apparaissent dans les journaux` : espions sur `console.info|warn|error`, aucun ne contient la base64 ni le texte des précisions.
- [ ] **Step 2 : les lancer** — `npx vitest run tests/api/mealPhoto.test.ts` → échec « Cannot find module ».
- [ ] **Step 3 : écrire `api/meal-photo.ts`** — mêmes étapes que `api/chat.ts` (jeton, corps, appel) ; consignes au modèle selon la spec §9.1 (recette habituelle, précisions qui priment, repères de protéines, fourchette honnête, `lowG ≤ somme ≤ highG`, ce qui manque en une phrase, seulement les protéines, `isMeal` faux si pas de repas) ; journal : tokens et motif de rejet seulement.
- [ ] **Step 4 : relancer** — tests verts ; `npx vitest run` (toute la suite), `npx tsc -b`, `npx tsc -p tsconfig.api.json --noEmit`, `npx oxlint` sans erreur ; chargement ESM de `api/meal-photo.ts` (script `registerHooks` de la mémoire `vercel-local-build-windows-eperm`) : POST sans jeton → 401.

### Task 3 : réduction de la photo et appel au serveur (client, sur la refonte commitée)

**Files :**
- Create : `src/lib/photo/shrinkPhoto.ts`
- Create : `src/features/nutrition/mealPhotoApi.ts`
- Test : `tests/lib/shrinkPhoto.test.ts`, `tests/features/nutrition/mealPhotoApi.test.ts`

**Interfaces :**
- Produces : `fitWithin(width: number, height: number, max = 1568): { width: number; height: number }` ; `shrinkPhoto(file: Blob): Promise<{ image: string; mediaType: 'image/jpeg' }>` (`createImageBitmap(file, { imageOrientation: 'from-image' })`, canevas, `toBlob('image/jpeg', 0.85)`, base64 sans préfixe `data:`) ; `estimateMeal(body: MealPhotoRequest): Promise<MealPhotoAnswer>` sur le modèle de `chatApi.ask`.

- [ ] **Step 1 : tests** — `fitWithin` : `4032×3024 → 1568×1176`, `3024×4032 → 1176×1568`, `8064×6048 → 1568×1176`, `1000×800 → 1000×800` ; `shrinkPhoto` (canevas et `createImageBitmap` simulés) renvoie toujours `image/jpeg`, même pour un fichier `image/heic` ; `estimateMeal` : POST sur `/api/meal-photo` avec `authorization: Bearer <jeton>`, erreur si la réponse n'est pas OK, erreur « Session expirée. » sans session.
- [ ] **Step 2 : les lancer** → échecs « Cannot find module ».
- [ ] **Step 3 : écrire les deux modules.**
- [ ] **Step 4 : relancer** → verts.

### Task 4 : feuille « Photo d'un repas » (écran, sur la refonte commitée)

**Files :**
- Create : `src/features/nutrition/useMealPhoto.ts`, `src/features/nutrition/MealPhotoSheet.tsx`
- Modify : `src/features/today/cards/ProteinCard.tsx` (bouton à côté de « Autre repas »), `src/features/nutrition/ProteinDetail.tsx` (bouton dans la carte « Autre repas »)
- Test : `tests/features/nutrition/MealPhotoSheet.test.tsx`

**Interfaces :**
- Consumes : tâche 3 ; `addMeal(meal: Meal)` de `useNutritionDay` ; style des feuilles existantes (`QuickMealsSheet`).
- Produces : `MealPhotoSheet({ onAdd, onClose }: { onAdd(meal: Meal): void; onClose(): void })`.

- [ ] **Step 1 : tests** (`estimateMeal` et `shrinkPhoto` simulés)
  - après « Estimer » : nom du plat, détail par aliment (« Reblochon · environ 80 g · 16 g de protéines »), « 28 à 38 g de protéines », phrase de ce qui manque, champ prérempli à 28 et bouton « Ajouter 28 g » ;
  - le chiffre modifié change le bouton (« Ajouter 32 g ») et l'ajout transmet `{ label: <nom du plat modifié>, grams: 32 }` ;
  - deux gestes rapides sur « Ajouter » n'appellent `onAdd` qu'une fois ;
  - « Relancer » renvoie la même photo avec les nouvelles précisions ;
  - photo sans repas : le message s'affiche, aucun bouton « Ajouter » ;
  - échec réseau : message d'erreur, photo et précisions gardées, « Estimer » de nouveau possible ;
  - « Annuler » ferme sans appeler `onAdd`.
- [ ] **Step 2 : les lancer** → échecs.
- [ ] **Step 3 : écrire le hook, la feuille et les deux boutons** selon la spec §8 ; aucun texte sur les calories.
- [ ] **Step 4 : relancer** → verts, puis toute la suite, `tsc -b`, oxlint.

### Task 5 : report sur la refonte et mise en production

- [ ] **Step 1 :** quand Brayan l'a demandé, commiter la branche `agent-expert` et la reporter sur la refonte commitée (séance suivante comprise). Conflits attendus : `src/features/chat/ChatPanel.tsx` et `tests/features/chat/ChatPanel.test.tsx` → garder la version de la refonte et y retirer `declare_missed_session` d'`ACTION_LABELS` ; retirer `sessionApi.declareMissedSession`.
- [ ] **Step 2 :** tâches 3 et 4 sur la base réunie.
- [ ] **Step 3 :** `npx vitest run`, `npx tsc -b`, `npx tsc -p tsconfig.api.json --noEmit`, `npx oxlint`, chargement ESM de `api/chat.ts`, `review.ts`, `health.ts`, `meal-photo.ts` → tout vert.
- [ ] **Step 4 :** avec l'accord explicite de Brayan, `npx vercel@latest deploy --prod` depuis cette copie ; puis POST sans jeton sur `/api/chat` et `/api/meal-photo` → 401 ; Brayan essaie une question à l'assistant et une photo sur l'iPhone.
