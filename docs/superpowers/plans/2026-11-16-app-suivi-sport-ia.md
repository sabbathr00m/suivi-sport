# Couche IA — Plan d'implémentation

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Execution mode chosen: **native** — implement every task in session, then one fresh reviewer on the whole branch at the end. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ajouter au socle l'assistant conversationnel en séance et le bilan hebdomadaire qui propose des ajustements validés par l'utilisateur.

**Architecture :** Les appels à l'API Anthropic passent par une fonction serverless Vercel qui vérifie d'abord le jeton Supabase de l'appelant. Les signaux (stagnation, déficit protéines, assiduité, tendance pondérale) sont calculés par des fonctions pures à partir des données, puis transmis au modèle sous forme de résumé compact — jamais la base brute. Les garde-fous sont appliqués **en code sur la sortie du modèle**, pas seulement demandés dans le prompt.

**Tech Stack :** Vercel Functions (Node), SDK Anthropic, Zod pour la validation de schéma, React, TypeScript, Vitest.

**Spec :** `docs/superpowers/specs/2026-11-16-app-suivi-sport-design.md`
**Plan précédent :** `docs/superpowers/plans/2026-11-16-app-suivi-sport-socle.md`

## Global Constraints

- `ANTHROPIC_API_KEY` vit uniquement en variable d'environnement Vercel, portée serveur. Elle ne doit apparaître dans aucun fichier versionné ni dans le bundle client.
- **Tout** appel à `/api/*` vérifie le jeton Supabase de l'appelant avant d'atteindre l'API Anthropic. Un appel non authentifié ne doit coûter aucun token.
- Le modèle ne reçoit jamais la base brute : uniquement les signaux calculés et un résumé d'historique.
- Routage : modèle rapide et économique pour le chat en séance, modèle plus capable pour le bilan hebdomadaire. Les références exactes se confirment à l'implémentation, elles évoluent.
- Les garde-fous de la section 10 de la spec sont des validations de code sur la sortie du modèle. Une instruction de prompt n'est pas une garantie.
- Le programme ne peut pas changer plus d'une fois toutes les deux semaines, quelle que soit la proposition produite.
- Toute mention de douleur ou de blessure déclenche un renvoi vers un professionnel de santé, sans tentative de diagnostic.

## Review Focus

- **Appel non authentifié à `/api/chat`** — répond 401 et n'émet aucun appel vers Anthropic. Un endpoint ouvert, c'est la facture d'API de quelqu'un d'autre. *(Tâche 1)*
- **Sortie du modèle hors schéma ou tronquée** — la proposition est écartée et journalisée, l'écran de bilan reste fonctionnel. *(Tâche 4)*
- **Proposition violant un garde-fou** — refusée par le code même si le modèle l'a produite et argumentée. *(Tâche 4)*
- **Première semaine, historique vide** — le bilan affiche un état initial et ne génère aucune proposition. *(Tâche 5)*
- **Même proposition refusée trois fois** — n'est plus jamais formulée. *(Tâche 5)*

---

## Structure des fichiers

| Fichier | Responsabilité |
|---|---|
| `api/_lib/auth.ts` | Vérification du jeton Supabase côté serveur |
| `api/_lib/anthropic.ts` | Client Anthropic et routage des modèles |
| `api/_lib/guards.ts` | Garde-fous appliqués aux sorties du modèle |
| `api/_lib/schemas.ts` | Schémas Zod des sorties structurées |
| `api/chat.ts` | Endpoint conversationnel |
| `api/review.ts` | Endpoint du bilan hebdomadaire |
| `src/lib/domain/signals.ts` | Détection des signaux, fonctions pures |
| `src/lib/domain/proposals.ts` | État et cycle de vie d'une proposition |
| `src/features/chat/ChatPanel.tsx` | Panneau de chat contextuel |
| `src/features/chat/useChat.ts` | Appels à `/api/chat` |
| `src/features/review/WeeklyReviewPage.tsx` | Écran de bilan |
| `src/features/review/ProposalCard.tsx` | Une proposition et ses trois actions |

---

### Task 1 : Relais serverless authentifié

**Files:**
- Create: `api/_lib/auth.ts`
- Create: `api/_lib/anthropic.ts`
- Create: `api/chat.ts`
- Test: `tests/api/auth.test.ts`

**Interfaces:**
- Produces:
  - `verifyRequest(req: Request): Promise<{ userId: string } | null>`
  - `callModel(tier: 'fast' | 'deep', messages: Message[], schema?: ZodSchema): Promise<unknown>`

- [ ] **Step 1 : Écrire les tests en échec**

```ts
test('verifyRequest renvoie null sans en-tête Authorization', ...)
test('verifyRequest renvoie null sur un jeton invalide', ...)
test('verifyRequest renvoie le userId sur un jeton valide', ...)
test('/api/chat répond 401 sans jeton et n appelle pas callModel', ...)
```

Le dernier test est le plus important du plan : il vérifie que `callModel` n'est **pas** atteint. Utiliser un espion.

- [ ] **Step 2 : Lancer les tests et vérifier l'échec**

Run : `npx vitest run tests/api/auth.test.ts`
Expected : FAIL

- [ ] **Step 3 : Implémenter `verifyRequest` et `callModel`**

`verifyRequest` valide le JWT via la clé publique du projet Supabase. `callModel` lit `ANTHROPIC_API_KEY` dans `process.env` et choisit le modèle selon `tier`.

- [ ] **Step 4 : Lancer les tests et vérifier le succès**

Run : `npx vitest run tests/api/auth.test.ts`
Expected : PASS

- [ ] **Step 5 : Déclarer la variable d'environnement**

Run : `vercel env add ANTHROPIC_API_KEY production`
Expected : la variable apparaît dans `filter_project_envs`, portée serveur uniquement, absente du bundle.

- [ ] **Step 6 : Commit**

```bash
git add api/_lib api/chat.ts tests/api
git commit -m "feat: relais Anthropic authentifié par jeton Supabase"
```

---

### Task 2 : Chat contextuel en séance

**Files:**
- Modify: `api/chat.ts`
- Create: `src/features/chat/ChatPanel.tsx`
- Create: `src/features/chat/useChat.ts`
- Test: `tests/features/chat/useChat.test.ts`, `tests/api/chat.test.ts`

**Interfaces:**
- Consumes: `verifyRequest`, `callModel` (Tâche 1)
- Produces: `useChat(context: ChatContext): { messages: ChatMessage[]; send(text: string): Promise<void> }`, où `ChatContext` porte l'exercice et la séance en cours quand le chat est ouvert depuis un exercice.

- [ ] **Step 1 : Écrire les tests en échec**

```ts
test('le chat ouvert depuis un exercice transmet son nom et ses alternatives', ...)
test('une demande de remplacement renvoie un exercice du même groupe musculaire', ...)
test('une mention de douleur produit un renvoi vers un professionnel', ...)
test('une mention de douleur ne produit aucun conseil de traitement', ...)
test('les messages sont persistés dans chat_messages', ...)
```

- [ ] **Step 2 : Lancer les tests et vérifier l'échec**

Run : `npx vitest run tests/features/chat tests/api/chat.test.ts`
Expected : FAIL

- [ ] **Step 3 : Implémenter l'endpoint et les composants**

`/api/chat` utilise le palier `fast`. Le contexte envoyé au modèle contient la séance du jour, l'exercice concerné et ses alternatives issues du catalogue — pas l'historique complet. La détection de douleur se fait côté serveur sur le message entrant, avant l'appel au modèle, et court-circuite la réponse.

- [ ] **Step 4 : Lancer les tests et vérifier le succès**

Run : `npx vitest run tests/features/chat tests/api/chat.test.ts`
Expected : PASS

- [ ] **Step 5 : Commit**

```bash
git add api/chat.ts src/features/chat tests/features/chat tests/api/chat.test.ts
git commit -m "feat: chat contextuel en séance"
```

---

### Task 3 : Moteur de signaux

**Files:**
- Create: `src/lib/domain/signals.ts`
- Test: `tests/domain/signals.test.ts`

**Interfaces:**
- Consumes: `weekBounds`, `movingAverage`, `weightTrend`, `dailyProtein` (plan 1, tâche 3)
- Produces: `detectSignals(input: SignalInput): Signal[]`, où `Signal` est `{ kind: 'stagnation' | 'protein_deficit' | 'low_adherence' | 'weight_plateau'; detail: Record<string, unknown> }`

- [ ] **Step 1 : Écrire les tests en échec**

```ts
test('stagnation détectée après trois séances à charge identique', ...)
test('pas de stagnation si la charge a augmenté sur l une des trois', ...)
test('pas de stagnation avec moins de trois séances', ...)
test('déficit protéines détecté à trois jours manqués sur sept', ...)
test('pas de déficit à deux jours manqués', ...)
test('assiduité faible détectée sous le seuil sur quatorze jours', ...)
test('plateau pondéral détecté sur trois semaines de pente plate', ...)
test('aucun signal sur un historique vide', ...)
```

- [ ] **Step 2 : Lancer les tests et vérifier l'échec**

Run : `npx vitest run tests/domain/signals.test.ts`
Expected : FAIL

- [ ] **Step 3 : Implémenter `detectSignals`**

Fonction pure, aucun accès à Supabase. Les seuils de la section 9 de la spec sont des constantes exportées et nommées, pas des nombres enfouis dans le code.

- [ ] **Step 4 : Lancer les tests et vérifier le succès**

Run : `npx vitest run tests/domain/signals.test.ts`
Expected : PASS

- [ ] **Step 5 : Commit**

```bash
git add src/lib/domain/signals.ts tests/domain/signals.test.ts
git commit -m "feat: détection déterministe des signaux"
```

---

### Task 4 : Propositions et garde-fous

**Files:**
- Create: `api/_lib/schemas.ts`
- Create: `api/_lib/guards.ts`
- Create: `api/review.ts`
- Create: `src/lib/domain/proposals.ts`
- Test: `tests/api/guards.test.ts`, `tests/api/review.test.ts`

**Interfaces:**
- Consumes: `callModel` (Tâche 1), `detectSignals` (Tâche 3)
- Produces:
  - `ProposalSchema` — schéma Zod : `{ kind, target, change, rationale }`
  - `applyGuards(p: Proposal, ctx: GuardContext): { ok: true } | { ok: false; reason: string }`

- [ ] **Step 1 : Écrire les tests en échec**

```ts
test('une sortie de modèle hors schéma est écartée sans exception', ...)
test('une sortie tronquée est écartée sans exception', ...)
test('un changement de programme à moins de deux semaines du dernier est refusé', ...)
test('une proposition abaissant la cible protéines sous le plancher est refusée', ...)
test('une proposition de refonte des exercices est refusée pendant la période débutant', ...)
test('une proposition d augmentation de charge conforme est acceptée', ...)
test('une proposition refusée est journalisée avec son motif', ...)
```

- [ ] **Step 2 : Lancer les tests et vérifier l'échec**

Run : `npx vitest run tests/api/guards.test.ts tests/api/review.test.ts`
Expected : FAIL

- [ ] **Step 3 : Implémenter les schémas, les garde-fous et l'endpoint**

`/api/review` utilise le palier `deep`. Il reçoit les signaux déjà calculés, demande au modèle une liste de propositions structurées, valide chacune contre `ProposalSchema` puis `applyGuards`, et n'écrit en base que celles qui passent les deux. Les refusées partent en journal avec leur motif — c'est ce qui permettra d'ajuster les prompts plus tard.

- [ ] **Step 4 : Lancer les tests et vérifier le succès**

Run : `npx vitest run tests/api/guards.test.ts tests/api/review.test.ts`
Expected : PASS

- [ ] **Step 5 : Commit**

```bash
git add api/_lib/schemas.ts api/_lib/guards.ts api/review.ts src/lib/domain/proposals.ts tests/api
git commit -m "feat: propositions structurées et garde-fous en code"
```

---

### Task 5 : Bilan hebdomadaire et versionnement

**Files:**
- Create: `src/features/review/WeeklyReviewPage.tsx`
- Create: `src/features/review/ProposalCard.tsx`
- Create: `src/features/review/useWeeklyReview.ts`
- Test: `tests/features/review/WeeklyReviewPage.test.tsx`

**Interfaces:**
- Consumes: `/api/review` (Tâche 4), `useChat` (Tâche 2)
- Produces: `useWeeklyReview(): { stats: WeekStats; proposals: Proposal[]; accept(id): Promise<void>; refuse(id): Promise<void> }`

- [ ] **Step 1 : Écrire les tests en échec**

```tsx
test('affiche séances réalisées, jours de cible protéines, poids moyen et tour de taille', ...)
test('un historique vide affiche un état initial sans proposition', ...)
test('accepter une proposition crée une nouvelle version de programme', ...)
test('refuser une proposition ne modifie pas le programme', ...)
test('une proposition refusée trois fois n est plus proposée', ...)
test('le bouton en discuter ouvre le chat avec la proposition en contexte', ...)
test('chaque proposition affiche son raisonnement', ...)
```

- [ ] **Step 2 : Lancer les tests et vérifier l'échec**

Run : `npx vitest run tests/features/review`
Expected : FAIL

- [ ] **Step 3 : Implémenter les composants**

Accepter une proposition insère une ligne dans `program_versions` et y rattache les `program_exercises` modifiés : l'ancienne version reste intacte et consultable. Le compteur de refus se calcule sur la paire `(kind, target)`, pas sur l'identifiant de la proposition.

- [ ] **Step 4 : Lancer les tests et vérifier le succès**

Run : `npx vitest run tests/features/review`
Expected : PASS

- [ ] **Step 5 : Vérifier le coût réel**

Run : un bilan complet en production, puis consulter la consommation dans la console Anthropic.
Expected : le coût d'un bilan est de l'ordre de quelques centimes. Au-delà, réduire le contexte envoyé avant d'aller plus loin.

- [ ] **Step 6 : Commit**

```bash
git add src/features/review tests/features/review
git commit -m "feat: bilan hebdomadaire et versionnement du programme"
```
