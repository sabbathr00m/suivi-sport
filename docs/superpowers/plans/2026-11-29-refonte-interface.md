# Refonte de l'interface — Plan d'implémentation

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal :** Remplacer l'interface actuelle (quatre onglets Séance, Protéines, Mesures, Bilan) par trois onglets dans l'esprit de l'app Santé d'iOS 27.3 (Aujourd'hui, Parcourir, Bilan) et un mode séance plein écran, avec des KPI et des graphiques pour toutes les mesures disponibles, y compris celles de la montre.

**Architecture :** Les calculs nouveaux (calendrier du programme, séries de la montre, sommeil, récupération, titre-phrase, protéines de la semaine, entraînement) sont des fonctions pures de `src/lib/domain`. Des hooks lisent Supabase sous RLS et fournissent des modèles déjà calculés à des composants d'affichage. Des composants de graphique SVG maison ne font que tracer des points reçus. Une coquille à trois onglets, gardés en mémoire, gère la navigation par l'historique du navigateur, le mode séance et les feuilles.

**Tech Stack :** React 18, TypeScript 7, Vite 8, Supabase (supabase-js), date-fns-tz, Vitest 5 avec Testing Library et jsdom. CSS et SVG maison. Aucune nouvelle dépendance.

**Spec :** `docs/superpowers/specs/2026-11-29-refonte-interface-design.md` (approuvée par Brayan le 29/11/2026), qui s'appuie sur `docs/superpowers/specs/2026-11-16-app-suivi-sport-design.md` et `docs/superpowers/specs/2026-11-29-raccord-apple-sante-design.md`. Maquettes : Figma « Suivi sport — refonte », page « Maquettes » (identifiants au §7.5 de la spec) ; tracés des icônes à l'annexe A de la spec.

**Branche :** `refonte-interface`, partie de `master` (55a4d61), copie de travail `C:\Users\Brayan\suivi-sport\.claude\worktrees\refonte-interface`. Référence : 424 tests sur 424 au vert, 35 fichiers.

## Global Constraints

- Pas de calories, nulle part : ni chiffre, ni graphique, ni anneau « Bouger ».
- Poids : la dernière pesée et sa date, jamais un « poids moyen » ; tendance sur 3 semaines (`weightTrend(…, PLATEAU_WEEKS)`).
- Protéines : cible 120 g, plancher 100 g, cible non modifiable dans l'interface.
- Haltères (matériel `Haltères` dans le catalogue) : la charge notée est celle **d'un** haltère, affichée « 12 kg par haltère » ; pas de 2,5 kg dans `DUMBBELL_INCREMENT_KG`, constante distincte de `LOAD_INCREMENT_KG`.
- Calculs dans `src/lib/domain`, en fonctions pures et testées. Les composants de graphique reçoivent des points déjà calculés et ne font ni moyenne, ni seuil, ni tri métier.
- IA inchangée : `/api/chat` et `/api/review` reçoivent les mêmes contextes, résumés et signaux. L'analyse du bilan ne part que lorsque l'onglet Bilan est affiché ; jamais d'appel au modèle en arrière-plan.
- Seuils : les constantes exportées existantes (`SHORT_NIGHT_HOURS`, `RESTING_HR_RISE_BPM`, `HRV_DROP_RATIO`, `BASELINE_DAYS`, `BASELINE_MIN_VALUES`, `STEPS_TARGET`, `SLEEP_TARGET_HOURS`, `RAMP_UP`…), jamais recopiées.
- Aucune nouvelle dépendance ; aucune migration ; aucune nouvelle table, colonne ou politique.
- Couleurs : uniquement les propriétés CSS du §7.1 de la spec (`--fond-page`, `--categorie-seance`…). Le texte ne prend jamais la couleur d'une catégorie ; l'identité passe par l'icône ou la marque voisine.
- Typographie : police système, tailles en `rem` sur la taille de texte d'iOS (`-apple-system-body`), chiffres-clés en `ui-rounded`.
- Accessibilité : cibles d'au moins 44 × 44 pt, texte à 4,5:1 au moins, contours des champs à 3:1 au moins, dans les deux thèmes ; chaque enregistrement (série, repas, mesure) et chaque annulation s'annonce dans un `role="status"`.
- Premier chargement de chaque page : des squelettes (`Skeleton`), jamais une page blanche ; changer d'onglet n'efface jamais l'écran.
- Textes en français, vouvoiement, phrases courtes ; nombres et dates par les fonctions de `src/lib/format.ts` (virgule décimale, espace insécable, vrai signe moins).
- Imports relatifs avec l'extension `.js` dans `src/lib/domain` : `health.ts`, `signals.ts` et `weeklyReview.ts` sont aussi chargés par `api/` en ESM natif.
- Pas de commit sans demande de Brayan : chaque tâche se termine sur une suite au vert, sans commit. Pas de mise en production ni de déploiement de prévisualisation sans son accord explicite.
- Supabase (projet `glstzsrbwocrpruvvurd`, offre gratuite) : avant toute vérification sur les vraies données, `get_project` doit renvoyer `ACTIVE_HEALTHY`.
- Brayan se connecte lui-même dans le navigateur intégré ; ne jamais saisir son mot de passe, ne jamais le déconnecter. Sa session est enregistrée pour l'origine `http://localhost:5173` : garder ce port.
- Commandes : `npx vitest run <fichiers>` (sans `rtk`, dont l'analyseur rend un JSON illisible), `npx tsc -b` puis vérifier que le code de sortie vaut 0, `npm run lint`, `npm run build`.
- Écrire les fichiers qui contiennent des apostrophes avec l'outil Write, jamais dans un heredoc.
- Les tests d'écran actuels sont réécrits en gardant ce qu'ils vérifient ; la suite complète ne descend jamais sous 424 tests et reste au vert à la fin de chaque tâche.

## Review Focus

- **Minuit à Paris pendant que l'app reste ouverte**, y compris en mode séance : tout passe au nouveau jour, et les séries de la veille ne s'affichent pas comme celles du jour. *(Tâches 4 et 13)*
- **Montre muette ou trouée** (jours manquants, aucune nuit, plus de 14 jours sans envoi) : aucune valeur « NaN », « Infinity » ou « 0 h 00 » inventée ; les cartes et les graphiques montrent un état vide, les colonnes manquantes restent vides. *(Tâches 10, 12 et 16)*
- **Annuler ou supprimer une série encore en vol ou non synchronisée** : la file locale reste cohérente, aucune série n'est écrasée ni perdue. *(Tâche 14)*
- **Valeurs extrêmes** (0 pas, 25 000 pas, nuit de 11 h, variabilité très haute) : l'échelle s'adapte, aucune marque ne sort du tracé. *(Tâches 10 et 16)*
- **Texte agrandi dans iOS et noms longs** (« Soulevé de terre roumain haltères ») : rien n'est coupé dans le mode séance, les pastilles et les tuiles ; le texte passe à la ligne. *(Tâche 20, vérification visuelle)*

---

## Structure des fichiers

| Fichier | Responsabilité |
|---|---|
| `src/styles/tokens.css` | Jetons de couleur clair et sombre, échelle typographique, rayons |
| `src/styles/base.css` | Racine typographique (taille iOS), mise en page, utilitaires |
| `src/styles/components.css` | Cartes, boutons, pastilles, barre d'onglets, feuilles, tuiles, squelettes |
| `src/styles/charts.css` | Styles des graphiques |
| `src/ui/*` | Composants partagés : icônes, cartes, boutons, pastille, contrôle segmenté, tuile, squelette, feuille, barre d'onglets, en-têtes |
| `src/navigation/routes.ts`, `useNavigation.ts` | Routes, lien avec l'adresse et l'historique |
| `src/lib/domain/schedule.ts` | Jours de séance avec la montée en charge |
| `src/lib/domain/series.ts`, `sleep.ts`, `recovery.ts` | Séries de la montre, habitude, sommeil, récupération |
| `src/lib/domain/today.ts` | Titre-phrase, pastilles, étapes, cartes conditionnelles d'Aujourd'hui |
| `src/lib/domain/training.ts` | Séances par semaine, courbes de charge, avancement de la séance |
| `src/charts/*` | Anneau, colonnes, courbe, barre segmentée, mini-graphiques |
| `src/features/health/*` | Lecture des données de la montre pour les vues |
| `src/features/today/*` | Onglet Aujourd'hui et ses cartes |
| `src/features/session/SessionMode.tsx` et voisins | Mode séance plein écran |
| `src/features/browse/*` | Onglet Parcourir et pages de détail |
| `src/features/review/ReviewPage.tsx`, `WeekTiles.tsx` | Onglet Bilan |
| `src/features/auth/ProfileSheet.tsx` | Feuille Profil |

Modifiés : `src/App.tsx`, `src/main.tsx`, `index.html`, `src/lib/format.ts`, `src/lib/domain/{signals,health,protein,progression,weeklyReview}.ts`, `src/features/session/{sessionApi,useSessionLog,types}.ts`, `src/features/nutrition/nutritionApi.ts`, `src/features/review/{useWeeklyReview.ts,ProposalCard.tsx}`, `src/features/chat/ChatPanel.tsx`, `src/features/auth/LoginPage.tsx`.
Supprimés à la tâche 20 : `SessionPage.tsx`, `SetRow.tsx`, `NutritionPage.tsx`, `QuickMealButtons.tsx`, `MeasurementsPage.tsx`, `TrendChart.tsx`, `WeeklyReviewPage.tsx`, `src/index.css`, et leurs tests une fois portés.

---

### Task 1 : Jetons, typographie et barre d'état

**Files:**
- Create: `src/styles/tokens.css`, `src/styles/base.css`
- Modify: `src/main.tsx` (importer `tokens.css` puis `base.css` avant `index.css`, gardé jusqu'à la tâche 20), `index.html`
- Test: `tests/styles/tokens.test.ts`

**Interfaces:**
- Produces : les propriétés du §7.1 de la spec, nommées en remplaçant `/` par `-` : `--fond-page`, `--fond-carte`, `--fond-carte-2`, `--fond-verre`, `--texte-principal`, `--texte-secondaire`, `--ligne-grille`, `--ligne-contour`, `--action-teinte`, `--action-encre`, `--action-sur-encre`, `--categorie-{seance,corps,proteines,sommeil,activite,coeur}`, `--voile-{seance,corps,proteines,sommeil,activite,coeur,teinte}`, `--sommeil-{eveil,paradoxal,leger,profond}`, `--etat-{bon,attention,serieux,critique}` ; l'échelle `--t-grand-titre: 2rem`, `--t-titre-phrase: 1.765rem`, `--t-section: 1.294rem`, `--t-carte: 1rem`, `--t-corps: 1rem`, `--t-secondaire: 0.882rem`, `--t-note: 0.765rem`, `--t-legende: 0.706rem`, `--t-axe: 0.647rem` (au moins 11 px) ; `--police-chiffres: ui-rounded, 'SF Pro Rounded', system-ui, sans-serif` ; `--rayon-carte: 24px`, `--rayon-tuile: 20px`, `--rayon-pastille: 16px`.

- [ ] **Step 1 : Écrire le test des jetons**

`tests/styles/tokens.test.ts` lit `src/styles/tokens.css` avec `readFileSync`, isole le bloc `:root { … }` et le bloc `@media (prefers-color-scheme: dark) { :root { … } }`, puis :

```ts
test('chaque jeton de la spec est défini en clair et en sombre', () => {
  for (const name of TOKEN_NAMES) {
    expect(lightBlock).toMatch(new RegExp(`--${name}:`))
    expect(darkBlock).toMatch(new RegExp(`--${name}:`))
  }
})
test('les valeurs de catégorie sont celles validées', () => {
  expect(value(lightBlock, 'categorie-seance')).toBe('#ff9500')
  expect(value(darkBlock, 'categorie-seance')).toBe('#d4760a')
  expect(value(lightBlock, 'categorie-proteines')).toBe('#34c759')
  expect(value(darkBlock, 'categorie-proteines')).toBe('#2aae4c')
  expect(value(lightBlock, 'texte-secondaire')).toBe('#636366')
  expect(value(darkBlock, 'ligne-contour')).toBe('#8e8e93')
})
```

`TOKEN_NAMES` liste les 36 noms ci-dessus ; `value()` renvoie la valeur en minuscules.

- [ ] **Step 2 : Lancer le test et le voir échouer**

Run : `npx vitest run tests/styles/tokens.test.ts`
Expected : FAIL (fichier `tokens.css` absent).

- [ ] **Step 3 : Écrire `tokens.css`, `base.css`, brancher `main.tsx`, régler `index.html`**

- Valeurs du §7.1 ; voiles en `rgb(… / 14 %)` en clair et `26 %` en sombre ; `--fond-verre` à 74 %.
- `base.css` : `html { font-size: 106.25%; font-family: system-ui, -apple-system, 'Segoe UI', sans-serif; }` puis `@supports (font: -apple-system-body) { html { font: -apple-system-body; } }`. Fond `var(--fond-page)` ; marges de sécurité avec `env(safe-area-inset-*)`.
- `index.html` : `apple-mobile-web-app-status-bar-style` passe à `black-translucent` ; `theme-color` vaut `#F2F2F7` en clair et `#000000` en sombre.

- [ ] **Step 4 : Lancer le test et le voir passer, puis la suite complète**

Run : `npx vitest run tests/styles/tokens.test.ts` puis `npx vitest run`
Expected : PASS ; 426 tests au moins, tous au vert.

---

### Task 2 : Icônes et composants de base

**Files:**
- Create: `src/ui/categories.ts`, `src/ui/Icon.tsx`, `src/ui/IconBadge.tsx`, `src/ui/Card.tsx`, `src/ui/Button.tsx`, `src/ui/Chip.tsx`, `src/ui/Segmented.tsx`, `src/ui/StatTile.tsx`, `src/ui/Skeleton.tsx`, `src/ui/BackButton.tsx`, `src/styles/components.css` (importé par `main.tsx`)
- Test: `tests/ui/Icon.test.tsx`, `tests/ui/controls.test.tsx`

**Interfaces:**
- Produces :
  - `type Category = 'seance' | 'corps' | 'proteines' | 'sommeil' | 'activite' | 'coeur'` ; `CATEGORY_ORDER: readonly Category[] = ['seance', 'corps', 'proteines', 'sommeil', 'activite', 'coeur']` ; `CATEGORY_LABEL: Record<Category, string>` = Entraînement, Corps, Protéines, Sommeil, Activité, Cœur.
  - `type IconName` : les 21 noms de l'annexe A ; `ICON_NAMES: readonly IconName[]` ; `Icon({ name, size = 24, label }: { name: IconName; size?: number; label?: string })` : SVG au trait `currentColor` ; `aria-hidden="true"` sans `label`, sinon `role="img"` et `aria-label`.
  - `IconBadge({ icon, tone, size = 30 }: { icon: IconName; tone: Category | 'teinte'; size?: number })`.
  - `Card({ children, label }: { children: ReactNode; label?: string })`, une `<section>` ; `CardHeader({ icon, tone, title, detail, onOpen }: { icon: IconName; tone: Category | 'teinte'; title: string; detail?: string; onOpen?: () => void })` : avec `onOpen`, le détail est un bouton nommé `Voir le détail : ${title}`.
  - `PrimaryButton`, `SecondaryButton`, `LinkButton` : `ButtonHTMLAttributes<HTMLButtonElement>`, classes `btn-principal`, `btn-secondaire`, `btn-lien`.
  - `Chip({ icon, tone, label, value, onClick }: { icon: IconName; tone: Category | 'teinte' | 'bon' | 'attention'; label: string; value: string; onClick?: () => void })`, bouton nommé `${label} : ${value}`.
  - `Segmented<T extends string>({ label, options, value, onChange }: { label: string; options: { value: T; label: string }[]; value: T; onChange(value: T): void })` : `role="radiogroup"`, options `role="radio"` avec `aria-checked`.
  - `StatTile({ icon, tone, label, value, unit, sub, warning }: { icon: IconName; tone: Category; label: string; value: string; unit?: string; sub?: string; warning?: boolean })` : `warning` affiche `<Icon name="attention" label="À surveiller" />`.
  - `Skeleton({ lines = 3 }: { lines?: number })`, décoratif (`aria-hidden`).
  - `BackButton({ label, onClick }: { label: string; onClick(): void })`, nommé `Retour : ${label}`.

- [ ] **Step 1 : Écrire les tests**

```ts
test('chaque icône de l’annexe A se dessine', () => {
  for (const name of ICON_NAMES) {
    const { container, unmount } = render(<Icon name={name} />)
    expect(container.querySelector('svg')).toHaveAttribute('aria-hidden', 'true')
    unmount()
  }
  expect(ICON_NAMES).toHaveLength(21)
})
test('une icône avec libellé est une image nommée', () => {
  render(<Icon name="attention" label="À surveiller" />)
  expect(screen.getByRole('img', { name: 'À surveiller' })).toBeInTheDocument()
})
test('le contrôle segmenté coche l’option choisie', async () => {
  render(<Segmented label="Période" options={[{ value: '7j', label: '7 jours' }, { value: '1m', label: '1 mois' }]} value="7j" onChange={onChange} />)
  expect(screen.getByRole('radio', { name: '7 jours' })).toHaveAttribute('aria-checked', 'true')
  await user.click(screen.getByRole('radio', { name: '1 mois' }))
  expect(onChange).toHaveBeenCalledWith('1m')
})
test('une pastille se lit libellé puis valeur', () => {
  render(<Chip icon="sommeil" tone="sommeil" label="Sommeil" value="6 h 40" onClick={onClick} />)
  expect(screen.getByRole('button', { name: 'Sommeil : 6 h 40' })).toBeInTheDocument()
})
test('une tuile à surveiller porte l’icône nommée', () => {
  render(<StatTile icon="activite" tone="activite" label="Pas" value="7 450" sub="par jour · objectif 8 000" warning />)
  expect(screen.getByRole('img', { name: 'À surveiller' })).toBeInTheDocument()
})
test('l’en-tête de carte ouvre le détail', async () => {
  render(<CardHeader icon="seance" tone="seance" title="Séance" detail="Bas du corps A" onOpen={onOpen} />)
  await user.click(screen.getByRole('button', { name: 'Voir le détail : Séance' }))
  expect(onOpen).toHaveBeenCalled()
})
test('le bouton retour nomme la page précédente', () => {
  render(<BackButton label="Parcourir" onClick={onClick} />)
  expect(screen.getByRole('button', { name: 'Retour : Parcourir' })).toBeInTheDocument()
})
```

- [ ] **Step 2 : Lancer les tests et les voir échouer**

Run : `npx vitest run tests/ui`
Expected : FAIL (modules absents).

- [ ] **Step 3 : Écrire les composants et `components.css`**

Tracés des icônes : annexe A de la spec, mot pour mot. Styles d'après les maquettes : cartes `--rayon-carte`, bouton principal capsule de 54 px sur `--action-encre`, pastilles `--rayon-pastille`, état `:active` légèrement enfoncé, aucune transition sous `prefers-reduced-motion: reduce`.

- [ ] **Step 4 : Lancer les tests et les voir passer, puis la suite complète**

Run : `npx vitest run tests/ui` puis `npx vitest run`
Expected : PASS ; tout au vert.

---

### Task 3 : Feuille accessible

**Files:**
- Create: `src/ui/Sheet.tsx`
- Test: `tests/ui/Sheet.test.tsx`

**Interfaces:**
- Produces : `Sheet({ title, onClose, children, footer }: { title: string; onClose(): void; children: ReactNode; footer?: ReactNode })`. `role="dialog"`, `aria-modal="true"`, nommée par son titre (`<h2>`) ; poignée et bouton `Fermer` ; Échap ferme ; un glissement vers le bas de plus de 80 px sur la poignée ferme ; focus sur le premier élément focalisable à l'ouverture et retour au déclencheur à la fermeture ; `document.body.style.overflow = 'hidden'` tant qu'elle est ouverte ; propriété CSS `--clavier` mise à jour depuis `window.visualViewport` (hauteur masquée par le clavier).

- [ ] **Step 1 : Écrire les tests**

```ts
test('la feuille reçoit le focus et se nomme par son titre', () => {
  render(<Sheet title="Profil" onClose={onClose}><input aria-label="Champ" /></Sheet>)
  expect(screen.getByRole('dialog', { name: 'Profil' })).toBeInTheDocument()
  expect(screen.getByLabelText('Champ')).toHaveFocus()
})
test('Échap et Fermer appellent onClose', async () => {
  render(<Sheet title="Profil" onClose={onClose}><p>Contenu</p></Sheet>)
  await user.keyboard('{Escape}')
  await user.click(screen.getByRole('button', { name: 'Fermer' }))
  expect(onClose).toHaveBeenCalledTimes(2)
})
test('le focus revient au déclencheur et la page défile de nouveau', async () => {
  render(<Harness />) // un bouton « Ouvrir » qui affiche la feuille, que onClose retire
  await user.click(screen.getByRole('button', { name: 'Ouvrir' }))
  expect(document.body.style.overflow).toBe('hidden')
  await user.keyboard('{Escape}')
  expect(screen.getByRole('button', { name: 'Ouvrir' })).toHaveFocus()
  expect(document.body.style.overflow).toBe('')
})
```

- [ ] **Step 2 : Lancer les tests et les voir échouer**

Run : `npx vitest run tests/ui/Sheet.test.tsx`
Expected : FAIL.

- [ ] **Step 3 : Écrire `Sheet.tsx`**

- [ ] **Step 4 : Lancer les tests et les voir passer, puis la suite complète**

Run : `npx vitest run tests/ui/Sheet.test.tsx` puis `npx vitest run`
Expected : PASS.

---

### Task 4 : Coquille à trois onglets, navigation, profil

**Files:**
- Create: `src/navigation/routes.ts`, `src/navigation/useNavigation.ts`, `src/ui/TabBar.tsx`, `src/ui/TabHeader.tsx`, `src/features/auth/ProfileSheet.tsx`
- Modify: `src/App.tsx`
- Test: `tests/navigation/routes.test.ts`, `tests/navigation/useNavigation.test.ts`, réécrire `tests/features/auth/App.test.tsx`, adapter `tests/features/auth/AppDate.test.tsx`

**Interfaces:**
- Consumes : `Sheet` (tâche 3), `Icon` (tâche 2), `PasswordForm` (existant).
- Produces :
  - `type Tab = 'aujourdhui' | 'parcourir' | 'bilan'` ; `type Detail = 'entrainement' | 'corps' | 'proteines' | 'sommeil' | 'activite' | 'coeur'` ; `type Route = { tab: Tab; detail: Detail | null; session: boolean }` ; `DEFAULT_ROUTE: Route = { tab: 'aujourdhui', detail: null, session: false }`.
  - `parseHash(hash: string): Route` et `toHash(route: Route): string` : `#aujourdhui`, `#parcourir`, `#bilan`, `#<onglet>/<détail>`, `#seance` (mode séance, au-dessus d'Aujourd'hui). Une adresse inconnue donne `DEFAULT_ROUTE`.
  - `useNavigation(): { route: Route; openTab(tab: Tab): void; openDetail(detail: Detail): void; openSession(): void; back(): void }`. `openTab` remplace l'entrée d'historique (`replaceState`) ; `openDetail` et `openSession` en ajoutent une (`pushState`) ; `back()` revient en arrière s'il existe une entrée ajoutée par l'app, sinon ramène à la racine de l'onglet ; `popstate` met la route à jour.
  - `TabBar({ tab, onChange }: { tab: Tab; onChange(tab: Tab): void })` : `<nav aria-label="Sections">`, trois boutons (Aujourd'hui, Parcourir, Bilan) avec icône et libellé, `aria-current="page"` sur l'onglet actif.
  - `TabHeader({ title, dateLabel, onAssistant, onProfile }: { title?: string; dateLabel?: string; onAssistant?: () => void; onProfile(): void })` : boutons `Assistant` (si fourni) et `Profil`.
  - `ProfileSheet({ email, syncLine, onClose }: { email: string; syncLine?: string; onClose(): void })` : champ `Compte` en lecture seule (via `PasswordForm`), ligne de synchronisation, bouton `Se déconnecter` puis confirmation dans la feuille : « Se déconnecter de ce compte ? » avec `Se déconnecter` (appelle `supabase.auth.signOut()`) et `Annuler`.
  - `App` : les trois onglets restent montés (attribut `hidden` sur les inactifs) ; tant que leurs pages ne sont pas écrites, ils affichent provisoirement `SessionPage` (Aujourd'hui), `MeasurementsPage` (Parcourir) et `WeeklyReviewPage` (Bilan), sous un `TabHeader`. Le changement de jour au retour au premier plan est conservé.

- [ ] **Step 1 : Écrire les tests de routes et de navigation**

```ts
test.each([
  [{ tab: 'aujourdhui', detail: null, session: false }, '#aujourdhui'],
  [{ tab: 'parcourir', detail: 'sommeil', session: false }, '#parcourir/sommeil'],
  [{ tab: 'aujourdhui', detail: 'proteines', session: false }, '#aujourdhui/proteines'],
  [{ tab: 'bilan', detail: null, session: false }, '#bilan'],
  [{ tab: 'aujourdhui', detail: null, session: true }, '#seance'],
])('%o ↔ %s', (route, hash) => {
  expect(toHash(route)).toBe(hash)
  expect(parseHash(hash)).toEqual(route)
})
test('une adresse inconnue ramène à Aujourd’hui', () => {
  expect(parseHash('#nimporte/quoi')).toEqual(DEFAULT_ROUTE)
})
test('ouvrir un détail ajoute une entrée, revenir la retire', () => {
  const { result } = renderHook(() => useNavigation())
  act(() => result.current.openTab('parcourir'))
  act(() => result.current.openDetail('sommeil'))
  expect(location.hash).toBe('#parcourir/sommeil')
  act(() => result.current.back())
  // jsdom ne déclenche pas popstate tout seul : le test émet l'événement après history.back()
  expect(result.current.route).toEqual({ tab: 'parcourir', detail: null, session: false })
})
test('changer d’onglet ne crée pas d’entrée d’historique', () => {
  const before = history.length
  act(() => result.current.openTab('bilan'))
  expect(history.length).toBe(before)
})
```

- [ ] **Step 2 : Réécrire `App.test.tsx` en gardant ses quatre vérifications**

```ts
test('affiche la page de connexion quand la session est nulle', …)        // inchangé
test('n affiche ni connexion ni application pendant le chargement', …)    // inchangé
test('affiche les trois onglets quand une session existe', () => {
  expect(within(screen.getByRole('navigation', { name: 'Sections' })).getAllByRole('button').map((b) => b.textContent))
    .toEqual(['Aujourd’hui', 'Parcourir', 'Bilan'])
})
test('le profil propose de définir le mot de passe du compte connecté', async () => {
  await user.click(screen.getAllByRole('button', { name: 'Profil' })[0])
  expect(within(screen.getByRole('dialog', { name: 'Profil' })).getByLabelText('Compte')).toHaveValue('moi@example.com')
})
test('la déconnexion demande une confirmation', async () => {
  await user.click(screen.getByRole('button', { name: 'Se déconnecter' }))
  expect(signOut).not.toHaveBeenCalled()
  await user.click(screen.getByRole('button', { name: 'Se déconnecter' }))
  expect(signOut).toHaveBeenCalledTimes(1)
})
```

Les pages provisoires sont simulées par `vi.mock` comme les hooks dans les tests actuels. `AppDate.test.tsx` garde ses deux tests (la date passe au nouveau jour au retour au premier plan, pas avant minuit) : seuls les sélecteurs changent.

- [ ] **Step 3 : Lancer les tests et les voir échouer**

Run : `npx vitest run tests/navigation tests/features/auth/App.test.tsx tests/features/auth/AppDate.test.tsx`
Expected : FAIL.

- [ ] **Step 4 : Écrire `routes.ts`, `useNavigation.ts`, `TabBar.tsx`, `TabHeader.tsx`, `ProfileSheet.tsx`, la nouvelle `App.tsx`**

- [ ] **Step 5 : Lancer les tests et les voir passer, puis la suite complète**

Run : `npx vitest run tests/navigation tests/features/auth` puis `npx vitest run`
Expected : PASS, tout au vert.

---

### Task 5 : Calendrier du programme et montée en charge

**Files:**
- Create: `src/lib/domain/schedule.ts`
- Modify: `src/lib/domain/signals.ts` (importe `programStart`, `plannedWeekdays` et `RAMP_UP` de `schedule.js`, réexporte `RAMP_UP` ; aucun changement de comportement)
- Test: `tests/domain/schedule.test.ts`

**Interfaces:**
- Produces (imports en `.js`, type `SessionRecord` importé de `./signals.js` par `import type`) :
  - `RAMP_UP` (déplacé tel quel), `programStart(sessions: SessionRecord[]): string | null`, `plannedWeekdays(week: number, programWeekdays: number[]): number[]` (déplacés).
  - `programWeekOf(start: string | null, day: string): number` : 1 sans première séance, sinon le numéro de semaine compté depuis le lundi de la première séance.
  - `isPlannedDay(sessions: SessionRecord[], programWeekdays: number[], day: string): boolean` : sans aucune séance, les règles de la semaine 1 s'appliquent.
  - `weekPlan(sessions: SessionRecord[], programWeekdays: number[], day: string): { weekday: number; day: string }[]` : jours prévus de la semaine (lundi–dimanche) qui contient `day`.
  - `nextPlannedDay(sessions: SessionRecord[], programWeekdays: number[], after: string): string | null` : premier jour prévu strictement après `after`, sur 14 jours au plus.

- [ ] **Step 1 : Écrire les tests** (programme du lundi au jeudi : `[1, 2, 3, 4]`)

```ts
const start = [{ day: '2026-11-30', programDayId: 'd1', status: 'done' }] as SessionRecord[]
test('avant toute séance, lundi et mercredi sont prévus, pas mardi', () => {
  expect(isPlannedDay([], WEEK, '2026-11-30')).toBe(true)
  expect(isPlannedDay([], WEEK, '2026-12-01')).toBe(false)
  expect(isPlannedDay([], WEEK, '2026-12-02')).toBe(true)
})
test('semaines 3 et 4 : lundi, mercredi et jeudi', () => {
  expect(programWeekOf('2026-11-30', '2026-12-17')).toBe(3)
  expect(isPlannedDay(start, WEEK, '2026-12-17')).toBe(true)
  expect(isPlannedDay(start, WEEK, '2026-12-15')).toBe(false)
})
test('à partir de la semaine 5, les quatre jours', () => {
  expect(isPlannedDay(start, WEEK, '2026-12-29')).toBe(true)
})
test('prochain jour prévu', () => {
  expect(nextPlannedDay([], WEEK, '2026-11-29')).toBe('2026-11-30')
  expect(nextPlannedDay(start, WEEK, '2026-12-01')).toBe('2026-12-02')
})
test('plan de la semaine 1', () => {
  expect(weekPlan(start, WEEK, '2026-12-01')).toEqual([{ weekday: 1, day: '2026-11-30' }, { weekday: 3, day: '2026-12-02' }])
})
```

- [ ] **Step 2 : Lancer les tests et les voir échouer**

Run : `npx vitest run tests/domain/schedule.test.ts`
Expected : FAIL.

- [ ] **Step 3 : Écrire `schedule.ts`, faire importer `signals.ts`**

- [ ] **Step 4 : Lancer les tests de domaine et les voir passer**

Run : `npx vitest run tests/domain` puis `npx vitest run`
Expected : PASS ; les tests de `signals` sont inchangés et au vert.

---

### Task 6 : Séries de la montre, habitude, sommeil

**Files:**
- Create: `src/lib/domain/series.ts`, `src/lib/domain/sleep.ts`
- Modify: `src/lib/domain/health.ts` (exporter `median`)
- Test: `tests/domain/series.test.ts`, `tests/domain/sleep.test.ts`

**Interfaces:**
- Consumes : `HealthDay`, `HealthNight`, `BASELINE_DAYS`, `BASELINE_MIN_VALUES`, `SHORT_NIGHT_HOURS`, `median` de `health.js` ; `HealthMetric`.
- Produces :
  - `type DayValue = { day: string; value: number | null }`.
  - `dailySeries(daily: HealthDay[], metric: HealthMetric, from: string, to: string): DayValue[]` : un élément par jour de `from` à `to` inclus, `null` quand la mesure manque ; deux valeurs le même jour : la dernière.
  - `weeklyMeans(series: DayValue[]): { weekOf: string; value: number | null }[]` : moyenne des jours mesurés de chaque semaine (lundi en `weekOf`).
  - `meanOf(series: DayValue[]): number | null`.
  - `baselineAt(daily: HealthDay[], metric: HealthMetric, before: string): number | null` : médiane des valeurs du `before − 28` au `before − 1`, à partir de 14 valeurs, arrondie au dixième.
  - `type SleepNight = HealthNight & { deepH: number | null; coreH: number | null; remH: number | null; awakeH: number | null; start: string | null; end: string | null }`.
  - `nightSeries(nights: SleepNight[], from: string, to: string): DayValue[]` (valeur : `asleepH`).
  - `sleepWeek(nights: SleepNight[], from: string, to: string): { averageHours: number | null; nightsMeasured: number; shortNights: number }`.
  - `type StageKey = 'eveil' | 'paradoxal' | 'leger' | 'profond'` ; `stagesOf(night: SleepNight): { key: StageKey; minutes: number; share: number }[] | null` : `null` si une phase manque ; ordre éveil, paradoxal, léger, profond ; parts calculées sur la somme des quatre.
  - `meanClock(times: (string | null)[]): string | null` : heure moyenne `HH:MM` à Paris, moyenne circulaire (23:40 et 00:20 donnent 00:00).

- [ ] **Step 1 : Écrire les tests**

```ts
test('jours manquants explicites', () => {
  expect(dailySeries([{ day: '2026-11-27', metric: 'steps', value: 7820 }, { day: '2026-11-29', metric: 'steps', value: 5250 }], 'steps', '2026-11-27', '2026-11-29'))
    .toEqual([{ day: '2026-11-27', value: 7820 }, { day: '2026-11-28', value: null }, { day: '2026-11-29', value: 5250 }])
})
test('moyennes par semaine du lundi au dimanche', () => {
  expect(weeklyMeans(series).map((w) => w.weekOf)).toEqual(['2026-11-16', '2026-11-23'])
})
test('habitude : rien sous 14 valeurs, la médiane au-delà', () => {
  expect(baselineAt(thirteenDays, 'resting_hr', '2026-11-29')).toBeNull()
  expect(baselineAt(fourteenDays, 'resting_hr', '2026-11-29')).toBe(56)
})
test('phases de la nuit en minutes et en parts', () => {
  expect(stagesOf({ night: '2026-11-30', asleepH: 6.47, awakeH: 0.2, remH: 82 / 60, coreH: 242 / 60, deepH: 64 / 60, start: null, end: null })?.map((s) => [s.key, s.minutes]))
    .toEqual([['eveil', 12], ['paradoxal', 82], ['leger', 242], ['profond', 64]])
  expect(stagesOf({ ...night, deepH: null })).toBeNull()
})
test('nuits courtes et moyenne', () => {
  expect(sleepWeek(nights, '2026-11-23', '2026-11-29')).toEqual({ averageHours: 7.05, nightsMeasured: 7, shortNights: 1 })
})
test('heure moyenne autour de minuit', () => {
  expect(meanClock(['2026-11-28T22:40:00Z', '2026-11-29T23:20:00Z'])).toBe('00:00')
  expect(meanClock([null])).toBeNull()
})
```

Valeurs de `nights` : 7,2 · 6,8 · 7,5 · 5,83 · 7,4 · 7,92 · 6,67 (maquette 9:291).

- [ ] **Step 2 : Lancer les tests et les voir échouer**

Run : `npx vitest run tests/domain/series.test.ts tests/domain/sleep.test.ts`
Expected : FAIL.

- [ ] **Step 3 : Écrire `series.ts` et `sleep.ts`, exporter `median`**

- [ ] **Step 4 : Lancer les tests et les voir passer, puis la suite complète**

Run : `npx vitest run tests/domain` puis `npx vitest run`
Expected : PASS.

---

### Task 7 : Récupération, titre-phrase, pastilles et formats de date

**Files:**
- Create: `src/lib/domain/recovery.ts`, `src/lib/domain/today.ts`
- Modify: `src/lib/format.ts`
- Test: `tests/domain/recovery.test.ts`, `tests/domain/today.test.ts`, `tests/lib/format.test.ts` (ajouts)

**Interfaces:**
- Consumes : `baselineAt` (tâche 6), `formatNumber`, `formatHours`, `formatCount`.
- Produces :
  - `format.ts` : `weekdayName(day: string): string` (« lundi »), `formatDayLong(day: string): string` (« Lundi 30 novembre »), `formatDayMonth(day: string): string` (« 30 novembre »), `formatWeekRange(from: string, to: string): string` (« du 23 au 29 novembre », « du 30 novembre au 6 décembre »), `formatClock(iso: string): string` (« 08:12 », heure de Paris).
  - `type Recovery = { state: 'bonne' | 'moins-bonne' | 'inconnue'; lastNightH: number | null; restingHr: { recent: number | null; usual: number | null }; hrv: { recent: number | null; usual: number | null }; reasons: ('nuit-courte' | 'repos-haut' | 'variabilite-basse')[] }` ; `recoveryOf(daily: HealthDay[], nights: HealthNight[], today: string): Recovery`. Règles du §9.3 de la spec : nuit datée du jour (`night === today`) ; récent = moyenne des jours mesurés du `today − 2` au `today` ; habitude = `baselineAt(daily, metric, today − 2)` ; « inconnue » quand il n'y a ni nuit ni habitude.
  - `type SessionStatus = 'en-cours' | 'terminee' | 'arretee' | 'manquee' | 'premiere' | 'a-faire' | 'repos'`.
  - `type TodayInput = { today: string; plannedToday: boolean; programDayName: string | null; exercises: { name: string; targetSets: number; lastLoad: number | null; suggestedLoad: number | null }[]; setsLogged: number; exercisesDone: number; exercisesTotal: number; sessionStatus: 'done' | 'partial' | 'skipped' | null; endedEarly: boolean; anySessionEver: boolean; nextSession: { day: string; name: string } | null; recovery: Recovery; proteinG: number; stepsToday: number | null }`.
  - `sessionStatusOf(input: TodayInput): SessionStatus` : dans l'ordre, terminée (`done`), arrêtée (`endedEarly` avec des séries), en cours (des séries), manquée (`skipped`), première (aucune séance jamais), à faire (jour prévu), repos.
  - `sessionLabel(name: string): string` : « Bas du corps A » → « bas du corps ».
  - `dayWord(day: string, today: string): string` : « aujourd’hui », « demain », sinon le jour de la semaine.
  - `headline(input: TodayInput): { title: string; subtitle: string }` : textes exacts du §8.2 de la spec.
  - `chipValues(input: TodayInput): Record<'seance' | 'proteines' | 'sommeil' | 'recuperation' | 'pas', string>`.
  - `startSteps(counts: { quickMeals: number; measurements: number; sessions: number }): { id: 'repas' | 'pesee' | 'seance'; done: boolean }[]`.
  - `weighInDue(lastWeighIn: string | null, today: string): boolean`.
  - `reviewCardOf(input: { today: string; firstReviewOn: string | null; established: boolean; pendingProposals: number; hasData: boolean }): { kind: 'a-ouvrir' } | { kind: 'a-decider'; count: number } | null`.
  - `SESSION_RESUME_HOURS = 2` ; `shouldOpenSession(input: { setsLogged: number; complete: boolean; ended: boolean; lastSetAt: string | null; now: Date }): boolean` : vrai si des séries existent, que la séance n'est ni complète ni arrêtée, et que la dernière série date de moins de 2 heures.

- [ ] **Step 1 : Écrire les tests** (extraits ; un test par règle)

```ts
test('récupération moins bonne après une nuit courte', () => {
  expect(recoveryOf(daily, [{ night: '2026-11-30', asleepH: 5.67 }], '2026-11-30')).toMatchObject({ state: 'moins-bonne', reasons: ['nuit-courte'] })
})
test('fréquence au repos +5 bpm sur 3 jours', () => {
  expect(recoveryOf(hrUp, nightsOk, '2026-11-30').reasons).toEqual(['repos-haut'])
})
test('variabilité à 80 % de l’habitude', () => {
  expect(recoveryOf(hrvDown, nightsOk, '2026-11-30').reasons).toEqual(['variabilite-basse'])
})
test('sans nuit ni habitude, inconnue', () => {
  expect(recoveryOf([], [], '2026-11-30').state).toBe('inconnue')
})
test('séance en cours', () => {
  expect(headline({ ...base, setsLogged: 6, exercisesDone: 2, exercisesTotal: 5 })).toEqual({ title: 'Séance en cours', subtitle: '2 exercices sur 5. Reprenez où vous en étiez.' })
  expect(headline({ ...base, setsLogged: 2, exercisesDone: 1, exercisesTotal: 5 }).subtitle).toBe('1 exercice sur 5. Reprenez où vous en étiez.')
})
test('séance du jour avec la progression la plus notable', () => {
  expect(headline(plannedMonday)).toEqual({ title: 'Séance du jour : bas du corps', subtitle: '5 exercices. Presse à cuisses : 82,5 kg proposés, vous avez validé vos 4 séries la dernière fois.' })
})
test('première séance, avant les règles du jour', () => {
  expect(headline({ ...sunday, anySessionEver: false, nextSession: { day: '2026-11-30', name: 'Bas du corps A' } })).toEqual({ title: 'Première séance demain', subtitle: 'Bas du corps A, 5 exercices. La première fois, prenez des charges confortables : l’app proposera ensuite la progression.' })
})
test('séance arrêtée, manquée, terminée', () => {
  expect(headline({ ...base, setsLogged: 9, exercisesDone: 3, endedEarly: true }).title).toBe('Séance arrêtée')
  expect(headline({ ...base, sessionStatus: 'skipped', nextSession: { day: '2026-12-02', name: 'Bas du corps B' } })).toEqual({ title: 'Séance manquée', subtitle: 'Prochaine séance mercredi : bas du corps.' })
  expect(headline({ ...base, sessionStatus: 'done', setsLogged: 16 })).toEqual({ title: 'Séance terminée', subtitle: '16 séries enregistrées.' })
})
test('repos et récupération moins bonne', () => {
  expect(headline(restBadRecovery)).toEqual({ title: 'Récupération moins bonne', subtitle: 'Nuit de 5 h 40, fréquence au repos à 62 bpm contre 56 d’habitude.' })
})
test('repos', () => {
  expect(headline(restDay)).toEqual({ title: 'Journée de récupération', subtitle: 'Prochaine séance lundi : bas du corps.' })
})
test('pastilles', () => {
  expect(chipValues(plannedMonday)).toEqual({ seance: 'À faire', proteines: '64 g', sommeil: '6 h 40', recuperation: 'Bonne', pas: '5 250' })
  expect(chipValues({ ...plannedMonday, recovery: unknownRecovery, stepsToday: null }).pas).toBe('—')
})
test('étapes pour bien démarrer', () => {
  expect(startSteps({ quickMeals: 0, measurements: 1, sessions: 0 })).toEqual([{ id: 'repas', done: false }, { id: 'pesee', done: true }, { id: 'seance', done: false }])
})
test('pesée due après 7 jours', () => {
  expect(weighInDue('2026-11-24', '2026-11-30')).toBe(false)
  expect(weighInDue('2026-11-23', '2026-11-30')).toBe(true)
  expect(weighInDue(null, '2026-11-30')).toBe(true)
})
test('carte du bilan', () => {
  expect(reviewCardOf({ today: '2026-12-07', firstReviewOn: '2026-12-07', established: false, pendingProposals: 0, hasData: true })).toEqual({ kind: 'a-ouvrir' })
  expect(reviewCardOf({ today: '2026-12-07', firstReviewOn: '2026-12-07', established: true, pendingProposals: 2, hasData: true })).toEqual({ kind: 'a-decider', count: 2 })
  expect(reviewCardOf({ today: '2026-12-03', firstReviewOn: '2026-12-07', established: false, pendingProposals: 0, hasData: true })).toBeNull()
})
test('ouverture directe en mode séance pendant 2 heures', () => {
  const input = { setsLogged: 3, complete: false, ended: false, lastSetAt: '2026-11-30T18:10:00Z', now: new Date('2026-11-30T19:30:00Z') }
  expect(shouldOpenSession(input)).toBe(true)
  expect(shouldOpenSession({ ...input, now: new Date('2026-11-30T20:15:00Z') })).toBe(false)
  expect(shouldOpenSession({ ...input, ended: true })).toBe(false)
  expect(shouldOpenSession({ ...input, complete: true })).toBe(false)
})
test('formats de date', () => {
  expect(formatDayLong('2026-11-30')).toBe('Lundi 30 novembre')
  expect(formatWeekRange('2026-11-30', '2026-12-06')).toBe('du 30 novembre au 6 décembre')
  expect(formatClock('2026-11-30T07:12:00Z')).toBe('08:12')
})
```

- [ ] **Step 2 : Lancer les tests et les voir échouer**

Run : `npx vitest run tests/domain/recovery.test.ts tests/domain/today.test.ts tests/lib/format.test.ts`
Expected : FAIL.

- [ ] **Step 3 : Écrire `recovery.ts`, `today.ts` et les formats**

- [ ] **Step 4 : Lancer les tests et les voir passer, puis la suite complète**

Run : `npx vitest run tests/domain tests/lib` puis `npx vitest run`
Expected : PASS.

---

### Task 8 : Protéines de la semaine, tour de taille, entraînement, pas de charge

**Files:**
- Create: `src/lib/domain/training.ts`
- Modify: `src/lib/domain/protein.ts`, `src/lib/domain/weeklyReview.ts`, `src/lib/domain/progression.ts`
- Test: `tests/domain/protein.test.ts`, `tests/domain/weeklyReview.test.ts`, `tests/domain/progression.test.ts` (ajouts), `tests/domain/training.test.ts`

**Interfaces:**
- Produces :
  - `proteinWeek(records: { day: string; proteinG: number; targetMet: boolean }[], today: string): { day: string; grams: number | null; met: boolean }[]` : 7 jours finissant à `today` ; un jour sans saisie (absent, ou 0 g sans cible atteinte) vaut `null`.
  - `waistChange(waists: DayPoint[], to: string): { lastCm: number | null; deltaCm4Weeks: number | null }` : extrait de `weekStats`, qui l'utilise désormais (aucun changement de comportement).
  - `progression.ts` : `LOAD_INCREMENT_KG = 2.5`, `DUMBBELL_INCREMENT_KG = 2.5`, `SECONDS_STEP = 5`, `DUMBBELL_EQUIPMENT = 'Haltères'`, `loadStep(equipment: string): number`.
  - `training.ts` : `sessionsPerWeek(sessions: SessionRecord[], programWeekdays: number[], today: string, weeks?: number): { weekOf: string; done: number; planned: number }[]` (8 semaines par défaut, dernière = semaine en cours, via `plannedDays` et `doneDays`) ; `loadPoints(entries: LoadHistoryEntry[]): DayPoint[]` ; `sessionProgress(exercises: { exerciseId: string; targetSets: number }[], sets: { exerciseId: string }[]): { done: number; total: number; current: string | null; complete: boolean }`.

- [ ] **Step 1 : Écrire les tests**

```ts
test('protéines des 7 derniers jours, aujourd’hui en cours', () => {
  const week = proteinWeek(records, '2026-11-30')
  expect(week).toHaveLength(7)
  expect(week.at(-1)).toEqual({ day: '2026-11-30', grams: 64, met: false })
  expect(week.filter((d) => d.met)).toHaveLength(3)
  expect(week.find((d) => d.day === '2026-11-26')?.grams).toBeNull()
})
test('tour de taille : écart sur 4 semaines à 3 jours près', () => {
  expect(waistChange([{ day: '2026-10-27', value: 93.5 }, { day: '2026-11-23', value: 92 }], '2026-11-29')).toEqual({ lastCm: 92, deltaCm4Weeks: -1.5 })
})
test('pas de charge des haltères', () => {
  expect(loadStep('Haltères')).toBe(DUMBBELL_INCREMENT_KG)
  expect(loadStep('Machine')).toBe(LOAD_INCREMENT_KG)
})
test('séances par semaine avec la montée en charge', () => {
  expect(sessionsPerWeek(firstWeek, [1, 2, 3, 4], '2026-12-03').at(-1)).toEqual({ weekOf: '2026-11-30', done: 2, planned: 2 })
})
test('avancement de la séance', () => {
  expect(sessionProgress([{ exerciseId: 'a', targetSets: 2 }, { exerciseId: 'b', targetSets: 3 }], [{ exerciseId: 'a' }, { exerciseId: 'a' }, { exerciseId: 'b' }]))
    .toEqual({ done: 1, total: 2, current: 'b', complete: false })
})
```

- [ ] **Step 2 : Lancer les tests et les voir échouer**

Run : `npx vitest run tests/domain/protein.test.ts tests/domain/weeklyReview.test.ts tests/domain/progression.test.ts tests/domain/training.test.ts`
Expected : FAIL sur les nouveaux tests seulement.

- [ ] **Step 3 : Écrire les fonctions ; `weekStats` appelle `waistChange`**

- [ ] **Step 4 : Lancer les tests et les voir passer, puis la suite complète**

Run : `npx vitest run tests/domain` puis `npx vitest run`
Expected : PASS.

---

### Task 9 : Lecture des données de la montre

**Files:**
- Create: `src/features/health/healthApi.ts`, `src/features/health/useHealth.ts`
- Test: `tests/features/health/healthApi.test.ts`, `tests/features/health/useHealth.test.ts`

**Interfaces:**
- Consumes : `SleepNight` (tâche 6), `HEALTH_METRICS`.
- Produces :
  - `HEALTH_VIEW_DAYS = 183` ; `type HealthData = { daily: HealthDay[]; nights: SleepNight[]; lastSyncAt: string | null }`.
  - `fetchHealth(today: string): Promise<HealthData>` : `health_daily` (`day, metric, value`, mesures de la liste blanche seulement), `health_sleep` (`night, asleep_h, deep_h, core_h, rem_h, awake_h, sleep_start, sleep_end`), tous deux depuis `today − 183` ; dernière ligne de `health_syncs` avec `days > 0`. Une erreur de lecture est levée.
  - `useHealth(date: Date): { loading: boolean; error: boolean; data: HealthData | null; reload(): void }` : relit au changement de jour et au retour au premier plan, en gardant les données affichées pendant la relecture.

- [ ] **Step 1 : Écrire les tests** (faux PostgREST de `tests/features/fakePostgrest.ts`)

```ts
test('lit les nuits avec leurs phases et la dernière synchronisation', async () => {
  backend.tables.health_sleep = [{ night: '2026-11-30', asleep_h: 6.67, deep_h: 1.07, core_h: 4.03, rem_h: 1.37, awake_h: 0.2, sleep_start: '2026-11-29T22:40:00Z', sleep_end: '2026-11-30T05:50:00Z' }]
  backend.tables.health_syncs = [{ received_at: '2026-11-30T07:12:00+00:00' }]
  const data = await fetchHealth('2026-11-30')
  expect(data.nights[0]).toEqual({ night: '2026-11-30', asleepH: 6.67, deepH: 1.07, coreH: 4.03, remH: 1.37, awakeH: 0.2, start: '2026-11-29T22:40:00Z', end: '2026-11-30T05:50:00Z' })
  expect(data.lastSyncAt).toBe('2026-11-30T07:12:00.000Z')
})
test('écarte une mesure hors liste blanche', …)
test('sans synchronisation, lastSyncAt est nul', …)
test('lit depuis 183 jours', async () => {
  await fetchHealth('2026-11-29')
  expect(backend.requests.some((url) => url.searchParams.get('day') === 'gte.2026-05-30')).toBe(true)
})
test('useHealth garde les données pendant la relecture', async () => {
  // fetchHealth simulé : première réponse, puis une promesse en attente
  expect(result.current.data).not.toBeNull()
  act(() => result.current.reload())
  expect(result.current.data).not.toBeNull()
})
test('useHealth signale une erreur de lecture', …)
```

- [ ] **Step 2 : Lancer les tests et les voir échouer**

Run : `npx vitest run tests/features/health`
Expected : FAIL.

- [ ] **Step 3 : Écrire `healthApi.ts` et `useHealth.ts`**

- [ ] **Step 4 : Lancer les tests et les voir passer, puis la suite complète**

Run : `npx vitest run tests/features/health` puis `npx vitest run`
Expected : PASS.

---

### Task 10 : Composants de graphique

**Files:**
- Create: `src/charts/scale.ts`, `src/charts/Ring.tsx`, `src/charts/BarChart.tsx`, `src/charts/LineChart.tsx`, `src/charts/SegmentedBar.tsx`, `src/charts/MiniBars.tsx`, `src/charts/MiniLine.tsx`, `src/styles/charts.css`
- Test: `tests/charts/Ring.test.tsx`, `tests/charts/BarChart.test.tsx`, `tests/charts/LineChart.test.tsx`, `tests/charts/SegmentedBar.test.tsx`

**Interfaces:**
- Consumes : `Category` (tâche 2).
- Produces :
  - `linear(domain: [number, number], range: [number, number]): (v: number) => number`.
  - `Ring({ value, target, floor, tone, size, label }: { value: number; target: number; floor?: number; tone: Category; size?: number; label: string })` : `role="img"`, `aria-label={label}`, attribut `data-fraction` = `min(value / target, 1)` arrondi au centième ; piste dans `--voile-<tone>` ; repère de plancher en marqueur cerclé.
  - `type Bar = { key: string; label: string; value: number | null; muted?: boolean; display: string }` ; `BarChart({ bars, max, references, ticks, tone, summary }: { bars: Bar[]; max: number; references?: { value: number; label: string; strong?: boolean }[]; ticks?: { value: number; label: string }[]; tone: Category; summary: string })` : une colonne `[data-bar]` par valeur non nulle, au plus 24 px de large, extrémité arrondie à 4 px ; une valeur nulle laisse le libellé sans colonne ; une valeur au-dessus de `max` est plafonnée au tracé ; toucher une colonne affiche son `display` dans un `role="status"` ; les lignes de référence sont nommées dans la légende ; `role="img"` et `aria-label={summary}` sur le tracé.
  - `type Point = { day: string; value: number | null }` ; `LineChart({ points, domain, ticks, tone, summary, baseline, markers, endLabel, xLabels }: { points: Point[]; domain: [number, number]; ticks: number[]; tone: Category; summary: string; baseline?: { value: number; label: string }; markers?: boolean; endLabel?: string; xLabels?: { index: number; label: string }[] })` : une valeur nulle coupe la courbe en segments ; trait de 2 px ; marqueurs d'au moins 8 px cerclés de 2 px du fond ; dernier point mis en avant ; `[data-baseline]` pour la ligne d'habitude, nommée dans la légende.
  - `SegmentedBar({ parts, summary }: { parts: { key: string; label: string; minutes: number; display: string; color: string }[]; summary: string })` : blocs séparés de 2 px, coins de 4 px, 28 px de haut ; la durée n'est imprimée que dans un bloc d'au moins 44 px de large, en blanc ou presque-noir selon la clarté de `color` ; légende de tous les libellés, avec la durée pour les blocs qui ne l'impriment pas.
  - `MiniBars({ values, max, tone, emphasizeLast }: { values: number[]; max: number; tone: Category; emphasizeLast?: boolean })` et `MiniLine({ values, tone }: { values: number[]; tone: Category })` : décoratifs (`aria-hidden`).
  - `BarChart`, `LineChart` et `SegmentedBar` accompagnent leur tracé d'une liste visuellement masquée, nommée par `summary`, d'un élément par valeur (« L : 7 820 pas »), pour les lecteurs d'écran.

- [ ] **Step 1 : Écrire les tests**

```ts
test('l’anneau se nomme et plafonne sa part', () => {
  render(<Ring value={64} target={120} floor={100} tone="proteines" label="64 g sur 120 g, plancher 100 g" />)
  expect(screen.getByRole('img', { name: '64 g sur 120 g, plancher 100 g' })).toHaveAttribute('data-fraction', '0.53')
  rerender(<Ring value={150} target={120} tone="proteines" label="150 g" />)
  expect(screen.getByRole('img', { name: '150 g' })).toHaveAttribute('data-fraction', '1')
})
test('une valeur manquante ne dessine pas de colonne', () => {
  render(<BarChart bars={[bar('L', 7820), bar('M', null), bar('M2', 5250)]} max={10500} tone="activite" summary="Pas" />)
  expect(document.querySelectorAll('[data-bar]')).toHaveLength(2)
  expect(screen.getAllByText('M')).toHaveLength(1)
})
test('une valeur extrême reste dans le tracé', () => {
  render(<BarChart bars={[bar('L', 25000)]} max={10500} tone="activite" summary="Pas" />)
  const rect = document.querySelector('[data-bar]')!
  expect(Number(rect.getAttribute('y'))).toBeGreaterThanOrEqual(0)
})
test('les lignes de référence sont nommées', () => {
  render(<BarChart bars={bars} max={9} references={[{ value: 7, label: 'objectif 7 h', strong: true }, { value: 6, label: 'nuit courte' }]} tone="sommeil" summary="Sommeil" />)
  expect(screen.getByText('objectif 7 h')).toBeInTheDocument()
  expect(screen.getByText('nuit courte')).toBeInTheDocument()
})
test('toucher une colonne affiche sa valeur', async () => {
  await user.click(screen.getAllByRole('button', { name: /L/ })[0])
  expect(screen.getByRole('status')).toHaveTextContent('7 820 pas')
})
test('les valeurs restent lisibles par un lecteur d’écran', () => {
  expect(within(screen.getByRole('list', { name: 'Pas' })).getByText('L : 7 820 pas')).toBeInTheDocument()
})
test('une valeur nulle coupe la courbe', () => {
  render(<LineChart points={[pt(56), pt(null), pt(57), pt(58)]} domain={[53, 61]} ticks={[54, 57, 60]} tone="coeur" summary="Fréquence au repos" baseline={{ value: 56, label: 'habitude' }} />)
  expect(document.querySelectorAll('path[data-segment]')).toHaveLength(2)
  expect(document.querySelector('[data-baseline]')).not.toBeNull()
})
test('la barre segmentée n’imprime que ce qui tient', () => {
  render(<SegmentedBar parts={NIGHT} summary="Nuit de 6 h 40" />)
  expect(screen.getByText('Éveil 12 min')).toBeInTheDocument()
  expect(screen.getByText('4 h 02')).toBeInTheDocument()
})
```

`NIGHT` reprend la maquette 4:2 (12, 82, 242 et 64 minutes) ; `bar(label, value)` fabrique une colonne avec `display: \`${formatCount(value)} pas\``.

- [ ] **Step 2 : Lancer les tests et les voir échouer**

Run : `npx vitest run tests/charts`
Expected : FAIL.

- [ ] **Step 3 : Écrire les composants et `charts.css`**

Marques d'après la spec §7.4 et les maquettes : grilles de 1 px pleines en `--ligne-grille`, textes d'axe en `--texte-secondaire` et `--t-axe`, colonnes atténuées à 40 % d'opacité (`muted`), chiffres d'axe en `tabular-nums`.

- [ ] **Step 4 : Lancer les tests et les voir passer, puis la suite complète**

Run : `npx vitest run tests/charts` puis `npx vitest run`
Expected : PASS.

---

### Task 11 : Hooks des protéines et des mesures

**Files:**
- Create: `src/features/nutrition/useNutritionDay.ts`, `src/features/measurements/useMeasurements.ts`
- Modify: `src/features/nutrition/nutritionApi.ts` (ajouter `fetchNutritionRange` et `fetchFirstNutritionDay`)
- Test: `tests/features/nutrition/useNutritionDay.test.ts`, `tests/features/measurements/useMeasurements.test.ts`

**Interfaces:**
- Consumes : `nutritionApi`, `measurementsApi`, `latestPerDay`, `weightTrend`, `PLATEAU_WEEKS`, `waistChange` (tâche 8), `dailyProtein`, `isTargetMet`.
- Produces :
  - `fetchNutritionRange(from: string, to: string): Promise<{ day: string; proteinG: number; targetMet: boolean }[]>` ; `fetchFirstNutritionDay(): Promise<string | null>` (premier jour avec des protéines ou la cible atteinte).
  - `useNutritionDay(date: Date): { loading: boolean; loadFailed: boolean; retry(): void; target: number; quickMeals: Meal[]; entries: Meal[]; deviation: boolean; total: number; met: boolean; saveFailed: boolean; week: { day: string; grams: number | null; met: boolean }[]; addMeal(meal: Meal): void; addGrams(grams: number): void; removeEntry(index: number): void; declareDeviation(): void; saveQuickMeals(meals: Meal[]): void }`. Même logique optimiste et mêmes appels que `NutritionPage` ; `addGrams` ajoute `{ label: 'Autre repas', grams }` ; `week` vient de `proteinWeek` (tâche 8) sur `fetchNutritionRange(today − 6, today)`, le jour courant reflétant les saisies locales.
  - `useMeasurements(date: Date): { loading: boolean; error: string | null; measurements: Measurement[]; weighIns: DayPoint[]; lastWeighIn: DayPoint | null; trendKgPerWeek: number | null; waist: { lastCm: number | null; deltaCm4Weeks: number | null }; save(entry: Omit<Measurement, 'measuredOn'>): Promise<boolean> }` : remplacement optimiste de la mesure du jour ; messages d'erreur de `MeasurementsPage` (« Les mesures n’ont pas pu être chargées. », « La mesure n’a pas été enregistrée. Elle reste affichée ; réessayez quand le réseau revient. ») ; `trendKgPerWeek` vaut `null` sous 2 pesées dans la fenêtre.

- [ ] **Step 1 : Porter les vérifications de logique des tests d'écran**

Chaque test de `NutritionPage.test.tsx` et de `MeasurementsPage.test.tsx` qui vérifie un appel d'API, un total, une cible, un écart, un échec d'enregistrement ou de chargement devient un test de hook (`renderHook`), avec les mêmes valeurs. Par exemple :

```ts
test('un repas récurrent ajouté part à l’enregistrement avec le total du jour', async () => {
  act(() => result.current.addMeal({ label: 'Skyr', grams: 20 }))
  act(() => result.current.addMeal({ label: 'Poulet riz', grams: 45 }))
  expect(result.current.total).toBe(65)
  expect(api.saveDay).toHaveBeenLastCalledWith({ day: '2026-11-18', entries: [{ label: 'Skyr', grams: 20 }, { label: 'Poulet riz', grams: 45 }], proteinG: 65, targetMet: false, deviationDeclared: false })
})
test('la mesure du jour remplace la précédente', async () => {
  await act(() => result.current.save({ weightKg: 84, waistCm: 91.5, armCm: null, thighCm: null, chestCm: null }))
  expect(result.current.measurements.filter((m) => m.measuredOn === '2026-11-30')).toHaveLength(1)
})
```

- [ ] **Step 2 : Lancer les tests et les voir échouer**

Run : `npx vitest run tests/features/nutrition/useNutritionDay.test.ts tests/features/measurements/useMeasurements.test.ts`
Expected : FAIL.

- [ ] **Step 3 : Écrire les hooks et les deux lectures**

- [ ] **Step 4 : Lancer les tests et les voir passer, puis la suite complète**

Run : `npx vitest run tests/features/nutrition tests/features/measurements` puis `npx vitest run`
Expected : PASS (les anciens tests d'écran restent verts jusqu'à leur remplacement).

---

### Task 12 : Onglet Aujourd'hui

**Files:**
- Create: `src/features/today/TodayPage.tsx` (conteneur), `src/features/today/TodayView.tsx` (affichage), `src/features/today/useTodayModel.ts`, `src/features/today/cards/{SessionCard,WeekCard,ProteinCard,SleepCard,RecoveryCard,StepsCard,WeighInCard,ReviewCard,StartChecklist}.tsx`, `src/features/session/useProgram.ts`, `src/features/review/useReviewStatus.ts`
- Modify: `src/features/session/sessionApi.ts` (ajouter `fetchProgramDays`, `fetchSessions`), `src/App.tsx` (monter `TodayPage`)
- Test: `tests/features/today/TodayView.test.tsx`, `tests/features/today/useTodayModel.test.ts`, `tests/features/session/sessionApi.test.ts` (ajouts), `tests/features/review/useReviewStatus.test.ts`

**Interfaces:**
- Consumes : `useSessionLog`, `useHealth`, `useNutritionDay`, `useMeasurements`, `fetchReview`, `fetchProposals`, `reviewPeriod`, tâches 5 à 8 et 10.
- Produces :
  - `fetchProgramDays(): Promise<{ id: string; weekday: number; name: string; exerciseCount: number }[]>` (version active) ; `fetchSessions(): Promise<SessionRecord[]>`.
  - `useProgram(): { loading: boolean; error: boolean; days: { id: string; weekday: number; name: string; exerciseCount: number }[]; sessions: SessionRecord[]; reload(): void }`.
  - `useReviewStatus(date: Date): { established: boolean; pendingProposals: number }` : lit `fetchReview(weekOf)` et `fetchProposals()`, sans jamais appeler `requestReview`.
  - `useTodayModel` calcule `firstReviewOn` comme `firstReviewDay` : la plus ancienne saisie (première séance de `useProgram`, premier jour de protéines par `fetchFirstNutritionDay`, première pesée de `useMeasurements`) plus `FIRST_REVIEW_AFTER_DAYS` ; `hasData` est vrai dès qu'une de ces saisies existe.
  - `type TodayModel` :

```ts
type TodayModel = {
  dateLabel: string                       // « Lundi 30 novembre »
  chips: Record<'seance' | 'proteines' | 'sommeil' | 'recuperation' | 'pas', string>
  headline: { title: string; subtitle: string }
  status: SessionStatus
  session: {
    name: string
    week: { weekday: number; letter: string; state: 'faite' | 'manquee' | 'aujourdhui' | 'a-venir' }[]
    doneCount: number
    plannedCount: number
    exercises: { name: string; target: string; load: string; note: string }[]
    offTrack: boolean                      // jour du programme pas encore prévu : « Faire la séance du jour »
  } | null
  protein: { total: number; target: number; floor: 100; quickMeals: Meal[]; remaining: string }
  sleep: { hours: number | null; stages: { key: StageKey; label: string; minutes: number; display: string }[] | null; comparison: string | null }
  recovery: Recovery & { sentence: string }
  steps: { today: number | null; bars: Bar[]; average: number | null }
  startSteps: { id: 'repas' | 'pesee' | 'seance'; done: boolean }[] | null
  weighInDue: boolean
  reviewCard: ReturnType<typeof reviewCardOf>
  syncLine: string | null                 // « Montre synchronisée aujourd’hui à 08:12 »
}
```

  - `TodayView({ model, actions }: { model: TodayModel; actions: { startSession(): void; addMeal(meal: Meal): void; openProtein(): void; openQuickMeals(): void; openDetail(detail: Detail): void; openBilan(): void; newMeasurement(): void; openAssistant(): void; openProfile(): void } })`.
  - `TodayPage({ date, nav }: { date: Date; nav: { startSession(): void; openDetail(detail: Detail): void; openBilan(): void; openAssistant(): void; openProfile(): void; newMeasurement(): void; openQuickMeals(): void } })` : premier chargement en squelettes, jamais de page blanche.

- [ ] **Step 1 : Écrire les tests de `TodayView`** (modèles de test construits d'après les maquettes 4:2 et 12:465)

```ts
test('les pastilles se lisent libellé et valeur', () => {
  render(<TodayView model={monday} actions={actions} />)
  expect(screen.getByRole('button', { name: 'Protéines : 64 g' })).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Récupération : Bonne' })).toBeInTheDocument()
})
test('le titre-phrase et la carte de séance', () => {
  expect(screen.getByRole('heading', { level: 1, name: /Séance du jour : bas du corps/ })).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Commencer la séance' }))
  expect(actions.startSession).toHaveBeenCalled()
})
test('un repas récurrent s’ajoute d’un geste', async () => {
  await user.click(screen.getByRole('button', { name: 'Shaker, 25 g' }))
  expect(actions.addMeal).toHaveBeenCalledWith({ label: 'Shaker', grams: 25 })
})
test('sans repas récurrent, la carte invite à en créer', async () => {
  render(<TodayView model={{ ...monday, protein: { ...monday.protein, quickMeals: [] } }} actions={actions} />)
  await user.click(screen.getByRole('button', { name: 'Créer mes repas récurrents' }))
  expect(actions.openQuickMeals).toHaveBeenCalled()
})
test('pour bien démarrer : 0 sur 3, absent une fois tout fait', () => {
  render(<TodayView model={firstLaunch} actions={actions} />)
  expect(screen.getByText('0 sur 3')).toBeInTheDocument()
  rerender(<TodayView model={{ ...firstLaunch, startSteps: null }} actions={actions} />)
  expect(screen.queryByText('Pour bien démarrer')).not.toBeInTheDocument()
})
test('mardi en semaine 1 : repos, avec la séance en option', () => {
  render(<TodayView model={tuesdayWeek1} actions={actions} />)
  expect(screen.getByRole('button', { name: 'Faire la séance du jour (haut du corps A)' })).toBeInTheDocument()
})
test('pesée due et bilan à ouvrir', () => {
  render(<TodayView model={{ ...monday, weighInDue: true, reviewCard: { kind: 'a-ouvrir' } }} actions={actions} />)
  expect(screen.getByText('Votre bilan de la semaine vous attend')).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Nouvelle mesure' })).toBeInTheDocument()
})
test('montre muette : états vides, aucun nombre inventé', () => {
  render(<TodayView model={noWatch} actions={actions} />)
  expect(screen.getByText('Pas de nuit reçue de la montre')).toBeInTheDocument()
  expect(document.body.textContent).not.toMatch(/NaN|Infinity|0 h 00/)
})
```

`noWatch` : `sleep.hours = null`, `recovery.state = 'inconnue'`, `steps.today = null`, sept colonnes nulles.

- [ ] **Step 2 : Écrire les tests de `useTodayModel`, `useReviewStatus` et des lectures**

```ts
test('le modèle suit la montée en charge et le prochain jour prévu', async () => {
  // hooks simulés : programme lundi–jeudi, première séance le 30/11, date le 01/12
  expect(result.current.model?.status).toBe('repos')
  expect(result.current.model?.session?.offTrack).toBe(true)
  expect(result.current.model?.headline.subtitle).toBe('Prochaine séance mercredi : bas du corps.')
})
test('useReviewStatus n’établit jamais le bilan', async () => {
  expect(api.requestReview).not.toHaveBeenCalled()
  expect(result.current).toEqual({ established: false, pendingProposals: 2 })
})
test('fetchProgramDays lit les jours de la version active', …)
test('fetchSessions lit date, jour de programme et statut', …)
```

- [ ] **Step 3 : Lancer les tests et les voir échouer**

Run : `npx vitest run tests/features/today tests/features/review/useReviewStatus.test.ts tests/features/session/sessionApi.test.ts`
Expected : FAIL.

- [ ] **Step 4 : Écrire la page, les cartes, le modèle, les hooks et les lectures ; monter `TodayPage` dans `App`**

Ordre des cartes : jour de séance, Séance, Protéines, Sommeil, Récupération, Pas ; jour de repos, Semaine après Sommeil et Récupération ; « Pour bien démarrer » juste après le titre-phrase ; Pesée et Bilan après la première carte. Textes des états vides : « Créez vos repas récurrents pour ajouter vos protéines d’un geste » avec le bouton `Créer mes repas récurrents`, « Pas de nuit reçue de la montre », « Pas encore de pas aujourd’hui ».

- [ ] **Step 5 : Lancer les tests et les voir passer, puis la suite complète**

Run : `npx vitest run tests/features/today tests/features/review tests/features/session` puis `npx vitest run`
Expected : PASS.

- [ ] **Step 6 : Vérifier dans le navigateur intégré**

Démarrer `suivi-sport-dev` (après avoir arrêté le serveur de la copie principale s'il tourne sur 5173), fenêtre 402 × 874, clair puis sombre. Comparer à la maquette 12:465 (situation réelle de Brayan : montre présente, aucune saisie). Aucune erreur dans la console.

---

### Task 13 : Mode séance, saisie

**Files:**
- Create: `src/features/session/SessionMode.tsx`, `src/features/session/Stepper.tsx`, `src/features/session/SetDots.tsx`, `src/features/session/NextExercises.tsx`, `src/features/session/FinishedCard.tsx`
- Modify: `src/features/session/types.ts` (`ProgramExercise.equipment: string`), `src/features/session/sessionApi.ts` (lire `exercises(id, name, unit, tracks_load, equipment)`), `src/features/session/useSessionLog.ts` (`nextLoad(past, loadStep(exercise.equipment))`, constantes importées de `progression.ts`), `src/App.tsx` (mode séance)
- Test: `tests/features/session/SessionMode.test.tsx` (portage des 12 tests de `SessionPage.test.tsx` et nouveaux), `tests/features/session/useSessionLog.test.ts` et `sessionApi.test.ts` (fixtures avec `equipment`)

**Interfaces:**
- Consumes : `useSessionLog` (existant), `sessionProgress` (tâche 8), `loadStep`, `SECONDS_STEP`, `DUMBBELL_EQUIPMENT`, `Sheet`, composants de base.
- Produces :
  - `SessionMode({ date, onBack, onOpenAssistant }: { date: Date; onBack(): void; onOpenAssistant(exerciseId: string | null): void })`.
  - `Stepper({ label, value, unit, step, onChange, inputMode, format }: { label: string; value: number | null; unit: string; step: number; onChange(value: number | null): void; inputMode: 'decimal' | 'numeric'; format(value: number): string })` : boutons `Diminuer ${label}` et `Augmenter ${label}` ; toucher la valeur ouvre un champ nommé `label`.
  - Libellés : cible « 4 séries de 10 répétitions » (ou « 3 séries de 40 s ») ; unité « kg » ou « kg par haltère » ; pastilles nommées « Série 1, faite », « Série 3, en cours », « Série 4, à venir », « Série 2, non synchronisée » ; bouton principal « Valider la série N » ; messages d'erreur actuels de `SetRow` (« La charge doit être supérieure à 0 kg. », « Le nombre de répétitions doit être un entier supérieur à 0. », « La durée doit être un nombre de secondes supérieur à 0. »).

- [ ] **Step 1 : Porter les tests de `SessionPage` et écrire les nouveaux** (même façon de simuler `useSessionLog` et `useChat`)

```ts
test('affiche l’exercice en cours et sa cible', () => {
  expect(screen.getByRole('heading', { name: 'Bas du corps A' })).toBeInTheDocument()
  expect(screen.getByText('Exercice 1 sur 3')).toBeInTheDocument()
  expect(screen.getByText('4 séries de 10 répétitions')).toBeInTheDocument()
})
test('rappelle la dernière charge', () => expect(screen.getByText(/Dernière fois : 40 kg/)).toBeInTheDocument())
test('préremplit la charge proposée', () => { /* suggestedLoad 42.5 */ expect(screen.getByRole('button', { name: 'Charge : 42,5 kg' })).toBeInTheDocument() })
test('valider envoie la série affichée', async () => {
  await user.click(screen.getByRole('button', { name: 'Valider la série 1' }))
  expect(logSet).toHaveBeenCalledWith({ exerciseId: 'presse', loadKg: 40, reps: 10 })
})
test('+ et − par pas de 2,5 kg et d’une répétition', async () => {
  await user.click(screen.getByRole('button', { name: 'Augmenter la charge' }))
  await user.click(screen.getByRole('button', { name: 'Diminuer les répétitions' }))
  await user.click(screen.getByRole('button', { name: 'Valider la série 1' }))
  expect(logSet).toHaveBeenCalledWith({ exerciseId: 'presse', loadKg: 42.5, reps: 9 })
})
test('exercice en secondes par pas de 5 s, sans charge', …)            // gainage : logSet { loadKg: null, reps: 45 }
test('une charge nulle saisie au clavier est refusée', …)              // « La charge doit être supérieure à 0 kg. », logSet non appelé
test('les séries faites se lisent dans les pastilles', …)              // 2 séries : « Série 1, faite », « Série 3, en cours »
test('après la dernière série prévue, l’exercice suivant devient l’exercice en cours', …)
test('toucher un exercice de la liste en fait l’exercice en cours', …)
test('une série non synchronisée se signale et se renvoie', async () => {
  expect(screen.getByRole('button', { name: 'Série 1, non synchronisée' })).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Renvoyer' }))
  expect(retryFailed).toHaveBeenCalled()
})
test('l’assistant s’ouvre sur l’exercice en cours', …)                 // onOpenAssistant('presse')
test('haltères : la charge est celle d’un haltère', …)                 // texte « kg par haltère »
test('séance complète : carte Séance terminée', …)
test('chargement en échec : message et Réessayer', …)                  // portage
test('jour sans séance au programme : message et retour', …)           // portage du test du vendredi
test('à minuit, le mode séance suit le nouveau jour', () => {
  rerender(<SessionMode date={tuesday} … />)
  expect(useSessionLogSpy).toHaveBeenLastCalledWith(tuesday)
})
```

- [ ] **Step 2 : Lancer les tests et les voir échouer**

Run : `npx vitest run tests/features/session/SessionMode.test.tsx`
Expected : FAIL.

- [ ] **Step 3 : Écrire le mode séance ; ajouter `equipment` ; brancher `loadStep`**

État local : charge de départ `suggestedLoad ?? lastLoad` (sinon vide, et la validation demande une charge pour un exercice à charge), répétitions cibles ; valeurs gardées d'une série à l'autre ; exercice en cours = choix de l'utilisateur, sinon `sessionProgress(...).current`.

- [ ] **Step 4 : Lancer les tests et les voir passer, puis la suite complète**

Run : `npx vitest run tests/features/session` puis `npx vitest run`
Expected : PASS (l'ancien `SessionPage.test.tsx` reste vert jusqu'à sa suppression).

- [ ] **Step 5 : Vérifier dans le navigateur intégré**

Ouvrir le mode séance un jour de séance (simuler un lundi en ne surchargeant que le constructeur `Date` sans argument, `Date.now` réel), comparer aux maquettes 7:143 et 7:236. **Ne valider aucune série** : ce serait écrire dans la vraie base.

---

### Task 14 : Corriger, annuler, terminer une séance

**Files:**
- Create: `src/features/session/EditSetSheet.tsx`, `src/features/session/UndoToast.tsx`
- Modify: `src/features/session/sessionApi.ts`, `src/features/session/useSessionLog.ts`, `src/features/session/types.ts`, `src/features/session/SessionMode.tsx`
- Test: `tests/features/session/useSessionLog.test.ts`, `tests/features/session/sessionApi.test.ts`, `tests/features/session/SessionMode.test.tsx`, `tests/features/auth/App.test.tsx` (ajouts)
- Modify aussi : `src/App.tsx` (ouverture directe en mode séance)

**Interfaces:**
- Produces :
  - `deleteSet(input: { day: string; programDayId: string; exerciseId: string; setNumber: number }): Promise<void>` ; `markSessionPartial(input: { day: string; programDayId: string }): Promise<void>`.
  - `SessionLog` gagne : `updateSet(key: string, change: { loadKg: number | null; reps: number }): Promise<void>` (réécrit sous le même numéro) ; `deleteLastSet(exerciseId: string): Promise<void>` (seulement la série au plus grand numéro de l'exercice) ; `deleteError: string | null` ; `ended: boolean` ; `endSession(): void` ; `lastSetAt: string | null` (heure de la dernière série : `performed_at` lu par `fetchSetsOfDay`, ou l'heure locale d'une série tout juste validée).
  - `App` : au lancement, si `shouldOpenSession` (tâche 7) est vrai pour la séance du jour, la route passe en mode séance (`openSession()`).
  - Clé d'arrêt sur l'iPhone : `suivi-sport:seance-arretee:<jour>`.
  - `UndoToast` : « Série N enregistrée · 82,5 kg × 10 » et `Annuler`, visible 6 s.
  - `EditSetSheet({ set, isLast, unit, step, onSave, onDelete, onClose })` : `Enregistrer` ; `Supprimer la série` seulement si `isLast`.
  - « Terminer la séance » en bas de la liste À suivre (au moins une série, séance incomplète), puis confirmation dans la page : « Terminer la séance maintenant ? Les séries non faites resteront à faire. »

- [ ] **Step 1 : Écrire les tests**

```ts
test('modifier une série la réécrit sous le même numéro', async () => {
  await act(() => result.current.updateSet(key, { loadKg: 45, reps: 8 }))
  expect(api.saveSet).toHaveBeenLastCalledWith(expect.objectContaining({ setNumber: 2, loadKg: 45, reps: 8 }))
})
test('supprimer la dernière série libère son numéro', async () => {
  await act(() => result.current.deleteLastSet('presse'))
  expect(api.deleteSet).toHaveBeenCalledWith({ day: '2026-11-30', programDayId: 'd1', exerciseId: 'presse', setNumber: 2 })
  await act(() => result.current.logSet({ exerciseId: 'presse', loadKg: 40, reps: 10 }))
  expect(api.saveSet).toHaveBeenLastCalledWith(expect.objectContaining({ setNumber: 2 }))
})
test('une série non synchronisée se supprime sur l’iPhone seulement', async () => {
  await act(() => result.current.deleteLastSet('presse'))
  expect(api.deleteSet).not.toHaveBeenCalled()
  expect(localStorage.getItem('suivi-sport:series-non-synchronisees:2026-11-30')).toBeNull()
})
test('annuler une série encore en vol la supprime une fois écrite', async () => {
  // saveSet renvoie une promesse résolue plus tard
  act(() => { void result.current.logSet(input) })
  await act(() => result.current.deleteLastSet('presse'))
  resolveSave()
  await waitFor(() => expect(api.deleteSet).toHaveBeenCalledTimes(1))
  expect(result.current.sets).toHaveLength(0)
})
test('un échec de suppression garde la série et le dit', async () => {
  api.deleteSet.mockRejectedValue(new Error('réseau'))
  await act(() => result.current.deleteLastSet('presse'))
  expect(result.current.sets).toHaveLength(2)
  expect(result.current.deleteError).toBe('La série n’a pas été supprimée. Vérifiez le réseau, puis réessayez.')
})
test('une séance terminée redevient partielle après une suppression', …)   // markSessionPartial appelé
test('l’arrêt de la séance vaut pour la journée', () => {
  act(() => result.current.endSession())
  expect(renderHook(() => useSessionLog(monday)).result.current.ended).toBe(true)
})
test('deleteSet filtre sur la séance, l’exercice et le numéro', async () => {
  expect(backend.requests.at(-1)?.searchParams.get('set_number')).toBe('eq.2')
})
test('le bandeau Annuler supprime la série qui vient d’être validée', …)   // deleteLastSet('presse')
test('la série validée s’annonce', () => {
  expect(screen.getByRole('status')).toHaveTextContent('Série 2 enregistrée · 40 kg × 10')
})
test('au lancement, une séance en cours rouvre le mode séance', () => {
  // App.test.tsx : useSessionLog simulé avec 3 séries, lastSetAt il y a 30 min, séance incomplète
  expect(location.hash).toBe('#seance')
})
test('seule la dernière série propose Supprimer', …)
test('Terminer la séance demande une confirmation puis revient', …)      // endSession puis onBack
```

- [ ] **Step 2 : Lancer les tests et les voir échouer**

Run : `npx vitest run tests/features/session`
Expected : FAIL sur les nouveaux tests.

- [ ] **Step 3 : Écrire les lectures, le hook et les deux composants**

Suppression d'une série `pending` : attendre la fin de son envoi, puis la supprimer en base si elle a été écrite ; d'une série `failed` : la retirer de la file locale.

- [ ] **Step 4 : Lancer les tests et les voir passer, puis la suite complète**

Run : `npx vitest run tests/features/session` puis `npx vitest run`
Expected : PASS.

---

### Task 15 : Assistant en feuille

**Files:**
- Modify: `src/features/chat/ChatPanel.tsx`, `src/App.tsx` (état de l'assistant ouvert depuis Aujourd'hui, le mode séance et le Bilan)
- Test: réécrire `tests/features/chat/ChatPanel.test.tsx`

**Interfaces:**
- Consumes : `Sheet`, `useChat` (inchangé).
- Produces : `ChatPanel({ context, title, onClose })` (signature inchangée) dans une `Sheet` ; `QUICK_PROMPTS = ['La machine est prise', 'Séance manquée', 'Écart au repas']`, affichées avant le premier message dans un contexte de séance ; remplaçants du catalogue en pastilles qui envoient `Remplacer par ${nom}` ; champ nommé `Message`, texte d'exemple « Écrivez ou choisissez… ».

- [ ] **Step 1 : Porter les 8 tests et ajouter les nouveaux**

```ts
test('une amorce envoie son texte', async () => {
  await user.click(screen.getByRole('button', { name: 'La machine est prise' }))
  expect(send).toHaveBeenCalledWith('La machine est prise')
})
test('un remplaçant du catalogue s’envoie d’un geste', async () => {
  await user.click(screen.getByRole('button', { name: 'Presse inclinée (machine)' }))
  expect(send).toHaveBeenCalledWith('Remplacer par Presse inclinée')
})
test('pas d’amorce de séance pour une proposition', …)
```

- [ ] **Step 2 : Lancer les tests et les voir échouer**

Run : `npx vitest run tests/features/chat`
Expected : FAIL.

- [ ] **Step 3 : Réécrire `ChatPanel` dans la feuille ; brancher les trois entrées dans `App`**

- [ ] **Step 4 : Lancer les tests et les voir passer, puis la suite complète**

Run : `npx vitest run tests/features/chat` puis `npx vitest run`
Expected : PASS.

---

### Task 16 : Onglet Parcourir et détails de la montre

**Files:**
- Create: `src/features/browse/BrowsePage.tsx`, `src/features/browse/useBrowseModel.ts`, `src/features/browse/DetailLayout.tsx`, `src/features/browse/SleepDetail.tsx`, `src/features/browse/ActivityDetail.tsx`, `src/features/browse/HeartDetail.tsx`
- Modify: `src/App.tsx` (monter Parcourir et les détails)
- Test: `tests/features/browse/BrowsePage.test.tsx`, `tests/features/browse/SleepDetail.test.tsx`, `tests/features/browse/ActivityDetail.test.tsx`, `tests/features/browse/HeartDetail.test.tsx`

**Interfaces:**
- Consumes : `useHealth`, `useProgram`, `useNutritionDay`, `useMeasurements`, tâches 6, 8 et 10, `healthStats` (VO2 max et son écart sur 8 semaines).
- Produces :
  - `type Period = '7j' | '1m' | '6m'` ; `DetailLayout({ backLabel, onBack, icon, tone, title, periods, period, onPeriod, children })`.
  - `BrowsePage({ date, onOpenDetail, onOpenProfile })` : tuiles dans l'ordre `CATEGORY_ORDER`, textes exacts : Entraînement `N sur M` « séances cette semaine » ; Corps `84,2 kg` « −0,4 kg par semaine » (sans pesée : « Pas encore de pesée ») ; Protéines `N sur 7` « jours à la cible de 120 g » ; Sommeil `7 h 03` « moyenne des 7 nuits » ; Activité `7 450` « pas par jour en moyenne » ; Cœur `57 bpm` « au repos, moyenne 7 jours ». Liste « Autres mesures de la montre » : Distance, Minutes d’exercice, Heures debout, Étages montés (vers Activité), VO2 max, Variabilité cardiaque (vers Cœur).
  - `SleepDetail({ date, onBack })` : 7 jours → 7 colonnes ; 1 mois → 30 colonnes ; 6 mois → moyennes par semaine ; références `objectif 7 h` (forte) et `nuit courte` (6 h) ; « MOYENNE PAR NUIT » ; phrase de synthèse ; nuit dernière en `SegmentedBar` avec le détail par phase en durée et en pourcentage ; horaires moyens « Coucher » et « Lever » (`meanClock`).
  - `ActivityDetail({ date, onBack })` : pas avec la référence `objectif 8 000` ; tuiles du jour Distance (km, une décimale), Minutes d’exercice, Heures debout, Étages, sans interprétation.
  - `HeartDetail({ date, onBack })` : fréquence au repos et variabilité en `LineChart` avec `baseline` = `baselineAt(daily, metric, today)` nommée « habitude (médiane des 28 jours précédents) » ; VO2 max en points avec l'écart sur 8 semaines ; la note exacte du §8.4 de la spec.
  - Sans données sur la période : « Pas de données de la montre sur cette période ».

- [ ] **Step 1 : Écrire les tests**

```ts
test('six tuiles dans l’ordre des couleurs', () => {
  expect(screen.getAllByRole('button', { name: /^Voir le détail/ }).map((b) => b.getAttribute('aria-label')))
    .toEqual(['Voir le détail : Entraînement', 'Voir le détail : Corps', 'Voir le détail : Protéines', 'Voir le détail : Sommeil', 'Voir le détail : Activité', 'Voir le détail : Cœur'])
})
test('la tuile Sommeil ouvre son détail', async () => {
  await user.click(screen.getByRole('button', { name: 'Voir le détail : Sommeil' }))
  expect(onOpenDetail).toHaveBeenCalledWith('sommeil')
})
test('sans pesée, la tuile Corps le dit', …)
test('sommeil : 30 colonnes sur un mois, références nommées', async () => {
  await user.click(screen.getByRole('radio', { name: '1 mois' }))
  expect(document.querySelectorAll('[data-bar]').length).toBeLessThanOrEqual(30)
  expect(screen.getByText('objectif 7 h')).toBeInTheDocument()
})
test('sommeil : horaires moyens', …)                        // « 23:40 », « 06:50 »
test('cœur : habitude nommée et note sans avis médical', () => {
  expect(screen.getAllByText('habitude (médiane des 28 jours précédents)').length).toBeGreaterThan(0)
  expect(screen.getByText(/pas un problème de santé/)).toBeInTheDocument()
})
test('activité : tuiles du jour', …)
test('montre arrêtée depuis plus de 14 jours : état vide', () => {
  expect(screen.getByText('Pas de données de la montre sur cette période')).toBeInTheDocument()
  expect(document.body.textContent).not.toMatch(/NaN|Infinity/)
})
test('valeurs extrêmes : l’échelle couvre la plus grande', …)  // 25 000 pas : max du tracé ≥ 25 000
```

- [ ] **Step 2 : Lancer les tests et les voir échouer**

Run : `npx vitest run tests/features/browse`
Expected : FAIL.

- [ ] **Step 3 : Écrire Parcourir, la mise en page des détails et les trois détails**

Échelle des colonnes : `max` = la plus grande valeur entre les données et les références, arrondie au-dessus.

- [ ] **Step 4 : Lancer les tests et les voir passer, puis la suite complète**

Run : `npx vitest run tests/features/browse` puis `npx vitest run`
Expected : PASS.

- [ ] **Step 5 : Vérifier dans le navigateur intégré** (maquettes 8:187, 8:372, 9:291, 9:418, 14:739), avec les vraies données de la montre de Brayan.

---

### Task 17 : Détails Protéines, Corps et Entraînement, feuilles de saisie

**Files:**
- Create: `src/features/nutrition/ProteinDetail.tsx`, `src/features/nutrition/QuickMealsSheet.tsx`, `src/features/measurements/BodyDetail.tsx`, `src/features/measurements/NewMeasurementSheet.tsx`, `src/features/browse/TrainingDetail.tsx`
- Modify: `src/features/session/sessionApi.ts` (ajouter `fetchTrainingHistory`), `src/App.tsx` (détails et feuilles)
- Test: `tests/features/nutrition/ProteinDetail.test.tsx`, `tests/features/nutrition/QuickMealsSheet.test.tsx`, `tests/features/measurements/BodyDetail.test.tsx`, `tests/features/measurements/NewMeasurementSheet.test.tsx`, `tests/features/browse/TrainingDetail.test.tsx`

**Interfaces:**
- Consumes : `useNutritionDay`, `useMeasurements`, `useProgram`, `summarizeHistory`, `loadPoints`, `sessionsPerWeek`, graphiques, `Sheet`.
- Produces :
  - `fetchTrainingHistory(since: string): Promise<{ sets: PastSet[]; names: Record<string, string> }>` (séries depuis `since`, avec le nom de l'exercice).
  - `ProteinDetail({ date, backLabel, onBack, onEditMeals })` : anneau, boutons nommés `${label}, ${grams} g`, champ `Protéines du repas (g)` avec l'unité dans le champ, bouton `Ajouter`, saisies du jour avec `Retirer` (nommé `Retirer ${label}, ${grams} g`), colonnes des 7 jours (cible `cible 120 g`, plancher `plancher 100 g`, jours sous la cible atténués, légende « cible atteinte », « cible manquée »), `Déclarer un écart aujourd’hui` puis le texte « Écart déclaré pour aujourd’hui ».
  - `QuickMealsSheet({ meals, onChange, onClose })` : portage de l'éditeur actuel (« Indiquez un nom et un nombre de grammes supérieur à 0. », `Supprimer le repas ${label}`, `Ajouter ce repas`).
  - `BodyDetail({ date, onBack, onNewMeasurement })` : périodes 3 mois, 6 mois, 1 an ; « DERNIÈRE PESÉE », « Pesée du 23/11 », tendance ; carte Tour de taille avec l'écart sur 4 semaines ; Mensurations ; « Prochaine pesée : aujourd’hui » ou « Prochaine pesée : lundi 7 décembre » ; sans pesée : « Pas encore de pesée ».
  - `NewMeasurementSheet({ date, onSave, onClose })` : champs `Poids (kg)` et `Tour de taille (cm)`, section « Mensurations · facultatif » (`Bras (cm)`, `Cuisse (cm)`, `Poitrine (cm)`), messages de validation actuels, annonce `Mesure enregistrée.`, bouton `Enregistrer la mesure`.
  - `TrainingDetail({ date, onBack })` : colonnes des séances faites par semaine sur 8 semaines (`display` « 3 sur 4 »), puis une courbe de charge par exercice ; état vide « Vos charges apparaîtront après votre première séance. »

- [ ] **Step 1 : Porter les vérifications d'écran de `NutritionPage.test.tsx` et `MeasurementsPage.test.tsx`**, puis écrire les nouvelles

```ts
test('un repas récurrent s’ajoute d’un geste et s’annonce', …)     // bouton « Skyr, 20 g » ; role status « Skyr ajouté : 20 g »
test('la saisie libre refuse 0 g', …)                              // « Indiquez un nombre de grammes supérieur à 0. »
test('retirer une saisie', …)                                      // bouton « Retirer Skyr, 20 g »
test('déclarer un écart', …)                                       // le bouton disparaît, « Écart déclaré pour aujourd’hui »
test('échec d’enregistrement signalé', …)                          // texte actuel de saveFailed
test('chargement en échec : Réessayer', …)
test('7 jours : 3 jours à la cible, les autres atténués', () => {
  expect(document.querySelectorAll('[data-bar][data-muted]')).toHaveLength(4)
})
test('feuille des repas : ajouter et supprimer', …)
test('mesure : poids et tour de taille obligatoires', …)           // deux messages actuels
test('mesure : facultatives vides ou positives', …)
test('mesure enregistrée annoncée', …)                             // role status « Mesure enregistrée. »
test('corps : dernière pesée, date et tendance', () => {
  expect(screen.getByText('84,2')).toBeInTheDocument()
  expect(screen.getByText(/Pesée du 23\/11/)).toBeInTheDocument()
})
test('corps sans pesée', …)
test('entraînement : état vide avant la première séance', …)
test('entraînement : une courbe par exercice travaillé', …)
```

- [ ] **Step 2 : Lancer les tests et les voir échouer**

Run : `npx vitest run tests/features/nutrition tests/features/measurements tests/features/browse/TrainingDetail.test.tsx`
Expected : FAIL sur les nouveaux fichiers.

- [ ] **Step 3 : Écrire les détails, les feuilles et la lecture d'entraînement ; brancher dans `App`**

- [ ] **Step 4 : Lancer les tests et les voir passer, puis la suite complète**

Run : `npx vitest run tests/features` puis `npx vitest run`
Expected : PASS.

- [ ] **Step 5 : Vérifier dans le navigateur intégré** (maquettes 13:571, 13:722, 14:615), **sans rien enregistrer** dans la vraie base.

---

### Task 18 : Onglet Bilan

**Files:**
- Create: `src/features/review/ReviewPage.tsx`, `src/features/review/WeekTiles.tsx`
- Modify: `src/features/review/useWeeklyReview.ts` (paramètre `enabled`), `src/features/review/ProposalCard.tsx`, `src/App.tsx`
- Test: `tests/features/review/ReviewPage.test.tsx` (portage des 25 tests de `WeeklyReviewPage.test.tsx`), `tests/features/review/useWeeklyReview.test.ts` (ajouts)

**Interfaces:**
- Consumes : `useWeeklyReview`, `ProposalCard`, `StatTile`, `signalText`, `proposalTitle`, `formatDayMonth`.
- Produces :
  - `useWeeklyReview(date: Date, enabled?: boolean): ReviewState` : avec `enabled = false`, lit les données sans jamais appeler `requestReview` ; l'analyse part quand `enabled` devient vrai, avec les règles actuelles (une fois par semaine, attente de la synchronisation).
  - `ReviewPage({ date, active, onOpenProfile, onDiscuss }: { date: Date; active: boolean; onOpenProfile(): void; onDiscuss(proposal: ReviewProposal): void })`, avec `useWeeklyReview(date, active)` ; `App` passe `active = route.tab === 'bilan'`.
  - Tuiles (`WeekTiles`) : « Séances » `N sur M` ; « Protéines » `N sur M` « jours à la cible » ; « Pesée de la semaine » `84,2 kg` et `−0,4 kg par semaine` (sans pesée : « Pas de pesée ») ; « Tour de taille » `92 cm` et `−1,5 cm en 4 semaines` ; « Pas » et « par jour · objectif 8 000 » ; « Sommeil » et « par nuit · 1 nuit sous 6 h » ; « Fréquence au repos » `57 bpm` et « habitude 56 » ; « Variabilité » `45 ms` et « habitude 46 » ; tuile large « Forme cardio (VO2 max) ». Données incomplètes : « données incomplètes (3 jours mesurés) ». Icône d'attention : `protein_deficit` → Protéines, `low_adherence` → Séances, `weight_plateau` → Pesée, `low_steps` → Pas, `short_sleep` → Sommeil, `resting_hr_up` → Fréquence au repos, `hrv_down` → Variabilité.
  - Sections : « Lecture de la semaine », « À décider » avec le nombre en pastille, « Chiffres de la semaine », « Points d’attention », ligne de synchronisation (règles actuelles à 48 h et 14 jours).
  - Avant le premier bilan : sans saisie, « Il arrivera une semaine après votre première saisie : une séance, des protéines ou une pesée. La lecture de l’IA et les propositions commenceront ce jour-là. » avec `Faire ma première pesée` ; première semaine, « Votre premier bilan arrivera le 25 décembre. » ; puis « La semaine de votre montre » (tuiles de la montre).

- [ ] **Step 1 : Porter les 25 tests et écrire les nouveaux**

Chaque test garde sa vérification ; seuls changent les libellés (« Poids moyen : 90,2 kg » devient la tuile « Pesée de la semaine » à « 90,2 kg » ; « premier bilan arrivera le 25/12 » devient « le 25 décembre »). Nouveaux :

```ts
test('onglet caché : jamais d’analyse', async () => {
  renderHook(() => useWeeklyReview(monday, false))
  await waitFor(() => expect(api.fetchReviewData).toHaveBeenCalled())
  expect(api.requestReview).not.toHaveBeenCalled()
})
test('l’analyse part quand l’onglet s’affiche', …)
test('la montre s’affiche avant le premier bilan', () => {
  expect(screen.getByRole('heading', { name: 'La semaine de votre montre' })).toBeInTheDocument()
  expect(screen.getByText('7 450')).toBeInTheDocument()
})
test('une tuile concernée par un signal porte l’alerte', …)
test('les propositions viennent avec leur nombre', …)
```

- [ ] **Step 2 : Lancer les tests et les voir échouer**

Run : `npx vitest run tests/features/review`
Expected : FAIL sur les nouveaux tests.

- [ ] **Step 3 : Écrire la page, les tuiles, le paramètre `enabled` ; restyler `ProposalCard` ; brancher dans `App`**

- [ ] **Step 4 : Lancer les tests et les voir passer, puis la suite complète**

Run : `npx vitest run tests/features/review` puis `npx vitest run`
Expected : PASS.

- [ ] **Step 5 : Vérifier dans le navigateur intégré** (maquettes 10:355, 10:557, 12:620) : avec les données réelles, l'état « avant le premier bilan » montre la semaine de la montre. Aucune analyse ne doit partir (la base n'a aucune saisie manuelle).

---

### Task 19 : Connexion

**Files:**
- Modify: `src/features/auth/LoginPage.tsx`
- Test: `tests/features/auth/LoginPage.test.tsx` (portage des 9 tests et nouveau)

**Interfaces:**
- Produces : identité (icône de l'app, « Suivi sport »), formulaire inchangé dans son comportement ; bouton `Mot de passe oublié ?` (`aria-expanded`) qui déplie l'explication et `Recevoir un lien par e-mail`.

- [ ] **Step 1 : Porter les tests ; ceux du lien ouvrent d'abord le dépliant ; ajouter :**

```ts
test('le lien par e-mail est replié derrière « Mot de passe oublié ? »', async () => {
  expect(screen.queryByRole('button', { name: 'Recevoir un lien par e-mail' })).not.toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Mot de passe oublié ?' }))
  expect(screen.getByRole('button', { name: 'Recevoir un lien par e-mail' })).toBeInTheDocument()
})
```

- [ ] **Step 2 : Lancer les tests et les voir échouer**

Run : `npx vitest run tests/features/auth/LoginPage.test.tsx`
Expected : FAIL.

- [ ] **Step 3 : Réécrire `LoginPage`**

- [ ] **Step 4 : Lancer les tests et les voir passer, puis la suite complète**

Run : `npx vitest run tests/features/auth` puis `npx vitest run`
Expected : PASS.

---

### Task 20 : Nettoyage, accessibilité et vérification finale

**Files:**
- Delete: `src/features/session/SessionPage.tsx`, `src/features/session/SetRow.tsx`, `src/features/nutrition/NutritionPage.tsx`, `src/features/nutrition/QuickMealButtons.tsx`, `src/features/measurements/MeasurementsPage.tsx`, `src/features/measurements/TrendChart.tsx`, `src/features/review/WeeklyReviewPage.tsx`, `src/index.css`, `tests/features/session/SessionPage.test.tsx`, `tests/features/nutrition/NutritionPage.test.tsx`, `tests/features/measurements/MeasurementsPage.test.tsx`, `tests/features/review/WeeklyReviewPage.test.tsx`
- Modify: `src/main.tsx` (retirer `index.css`)

- [ ] **Step 1 : Vérifier que chaque test supprimé a son équivalent porté**

Pour chacun des quatre fichiers, relire ses tests et nommer le test porté qui vérifie la même chose (tâches 11, 13, 17, 18). Un test sans équivalent est porté avant la suppression.

- [ ] **Step 2 : Supprimer les fichiers et l'import**

- [ ] **Step 3 : Lancer toute la suite et compter**

Run : `npx vitest run`
Expected : tout au vert, au moins 424 tests (lire le total dans la sortie).

- [ ] **Step 4 : Types, lint, construction**

Run : `npx tsc -b` (code de sortie 0), `npm run lint` (aucune erreur), `npm run build` (succès).

- [ ] **Step 5 : Vérification visuelle complète dans le navigateur intégré**

Vérifier d'abord que `get_project` renvoie `ACTIVE_HEALTHY`. Puis, à 402 × 874, en clair et en sombre, avec les vraies données : Aujourd'hui (premier lancement), mode séance (lundi simulé), Parcourir, les six détails, la feuille Nouvelle mesure, la feuille Repas récurrents, l'assistant, le profil, le Bilan, la connexion (sans déconnecter Brayan : sur une page de test isolée ou par lecture du composant). Comparer à chaque maquette ; aucune erreur dans la console ; aucune requête en échec.

- [ ] **Step 6 : Texte agrandi et noms longs** *(Review Focus)*

Forcer `html { font-size: 130% }` dans la page (outil JavaScript du navigateur, pour l'inspection) et vérifier que le mode séance, les pastilles et les tuiles passent à la ligne sans rien couper, notamment avec « Soulevé de terre roumain haltères ». Vérifier les noms accessibles et les rôles avec `read_page` (pastilles, séries, graphiques, feuilles).

---

### Task 21 : Validation sur l'iPhone

- [ ] **Step 1 : Ouvrir le serveur de développement sur le réseau local**

Ajouter au lancement de `suivi-sport-dev` l'option `--host` (arguments `["run", "dev", "--", "--host"]` dans `.claude/launch.json`), redémarrer le serveur, relever l'adresse réseau donnée par Vite (le PC est sur le partage de connexion de l'iPhone, `172.20.10.8` au 29/11). Si le pare-feu de Windows demande l'autorisation pour Node, c'est à Brayan de répondre.

- [ ] **Step 2 : Brayan ouvre l'adresse dans Safari sur son iPhone, se connecte lui-même et parcourt les écrans**

Lui rappeler ce qui ne marche pas en local (le chat et l'analyse du bilan passent par les fonctions Vercel) et que toute saisie (série, repas, pesée) écrit dans sa vraie base. Points à vérifier sur l'appareil : barre d'état en sombre, clavier sur les feuilles, texte agrandi, gestes (retour, glisser pour fermer), lisibilité en salle.

- [ ] **Step 3 : Corriger ses retours, en gardant la suite au vert**

- [ ] **Step 4 : Proposer la suite sans l'engager**

Commit, déploiement de prévisualisation et mise en production ne se font que sur sa demande explicite.
