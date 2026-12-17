# Programme à la maison (lot 2) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let Brayan train at home with one adjustable dumbbell and bodyweight: real dumbbell loads, rep ranges, warm-up and cool-down in the session screen, exercise photos with French cues, a coach that knows his equipment, and a version 2 of the program.

**Architecture:** Routines (warm-up, cool-down) live as JSON on each program day and are versioned with the program; the dumbbell's possible loads and the available equipment live in the profile; exercise guides (photos, cues) live in the code, keyed by exercise slug. Tasks 1 to 9 do not depend on Brayan's equipment answers; task 10 writes the program data once he answers.

**Tech Stack:** React 18, TypeScript strict, Vite 8, Vitest 5 + Testing Library + jsdom, oxlint, Vercel functions (`api/`), Supabase Postgres 17 (RLS).

**Spec:** `docs/superpowers/specs/2026-12-17-programme-maison-design.md`

## Global Constraints

- No new npm dependency. UI text and code comments in French, identifiers in English.
- `npx tsc -b`, `npx oxlint` (exactly 11 warnings, all `react/set-state-in-effect`, none new), `npx vitest run`, `npm run build` all pass before each commit of a task that touches code.
- New fields on shared types (`ProgramExercise`, `ProgramDay`) are optional, so existing test fixtures keep compiling; absent means "behave as today".
- Equipment value for the single adjustable dumbbell: `Haltère` (exact string). `Haltères` keeps meaning two dumbbells, load noted per dumbbell.
- Fallback load step when the dumbbell list is empty or the equipment is not `Haltère`: today's `loadStep(equipment)` (2,5 kg).
- Never read or write the production database. SQL is checked locally (task 9) only.
- Commits: Conventional Commits in English, ending with the two trailer lines `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>` and `Claude-Session: https://claude.ai/code/session_01HQzN1jgJzqx1Y7aNHhsG2t`. Branch `claude/project-thread-eruh9w`; do not push from a task.
- The repository is public: no personal value (weight, pain, real loads of Brayan) in tests or comments; tests use invented loads.

## Review Focus

- A load typed by hand that is not on the dumbbell (13 kg on a 2–20 kg by 2 kg dumbbell): « + » gives 14, « − » gives 12, and a validated session at 13 kg suggests 14 kg next time. Test in task 1.
- Profile without dumbbell loads (empty list) or a `Haltère` exercise in an old version: steps of 2,5 kg, no crash, no « Haltère au maximum » line. Tests in tasks 1 and 4.
- Malformed routine JSON in the database (`null`, `{}`, `steps` empty, a step without `label`, a non-string `guide`): no card, no crash; a valid step next to an invalid one keeps only the valid one. Test in task 3.
- Version 1 days (gym): no routine card, `Haltères` still shows « kg par haltère » and steps of 2,5 kg; reps without range read as today (« 4 séries de 10 répétitions »). Tests in tasks 2 and 7.
- `accept_proposal` on a version with routines copies `warmup` and `cooldown`; a « volume » proposal on 8-12 to 15 gives 11-15, and on 3-5 to 4 gives 2-4 (bottom never below 1). Test in task 9.

---

### Task 1: Dumbbell loads and units (domain)

**Files:**
- Modify: `src/lib/domain/progression.ts`
- Test: `tests/domain/progression.test.ts`

**Interfaces:**
- Produces (all exported from `src/lib/domain/progression.ts`):
  - `SINGLE_DUMBBELL_EQUIPMENT = 'Haltère'`
  - `isDumbbell(equipment: string): boolean` — true for `Haltère` and `Haltères`.
  - `loadUnitOf(equipment: string): string` — `'kg par haltère'` for `Haltères`, `'kg'` otherwise.
  - `stepLoad(load: number | null, direction: 1 | -1, equipment: string, dumbbellLoads: readonly number[]): number | null`
  - `type LoadSuggestion = { load: number | null; atMax: boolean }`
  - `suggestLoad(history: LoadHistoryEntry[], equipment: string, dumbbellLoads: readonly number[]): LoadSuggestion`
  - `nextLoad`, `loadStep`, `LOAD_INCREMENT_KG`, `DUMBBELL_INCREMENT_KG`, `DUMBBELL_EQUIPMENT`, `SECONDS_STEP` unchanged.

- [ ] **Step 1: Write the failing tests** (`const loads = [2, 4, 6, 8, 10, 12, 14, 16, 18, 20]`)
  - `stepLoad(12, 1, 'Haltère', loads)` → 14; `stepLoad(12, -1, 'Haltère', loads)` → 10.
  - Off-list value: `stepLoad(13, 1, 'Haltère', loads)` → 14; `stepLoad(13, -1, 'Haltère', loads)` → 12.
  - Bounds: `stepLoad(20, 1, …)` → 20; `stepLoad(2, -1, …)` → 2; `stepLoad(25, 1, …)` → 25 (above max stays); `stepLoad(1, -1, …)` → 1.
  - No value: `stepLoad(null, 1, 'Haltère', loads)` → 2 (lightest); `stepLoad(null, -1, 'Haltère', loads)` → 2.
  - Fallback: `stepLoad(12, 1, 'Haltère', [])` → 14.5; `stepLoad(40, 1, 'Machine', loads)` → 42.5; `stepLoad(2.5, -1, 'Machine', [])` → 2.5 (never below one step); `stepLoad(null, 1, 'Machine', [])` → 2.5.
  - Unsorted or duplicated list behaves as sorted unique: `stepLoad(4, 1, 'Haltère', [8, 4, 4, 6])` → 6.
  - `suggestLoad([{ day: '2026-12-01', load: 12, allRepsCompleted: true }], 'Haltère', loads)` → `{ load: 14, atMax: false }`; at 20 → `{ load: null, atMax: true }`; at 13 → `{ load: 14, atMax: false }`; incomplete → `{ load: null, atMax: false }`; empty history → `{ load: null, atMax: false }`; `'Machine'` at 40 → `{ load: 42.5, atMax: false }`; `'Haltère'` with `[]` at 12 → `{ load: 14.5, atMax: false }`.
  - `loadUnitOf('Haltères')` → `'kg par haltère'`; `loadUnitOf('Haltère')` → `'kg'`; `isDumbbell('Haltère')` and `isDumbbell('Haltères')` true, `isDumbbell('Machine')` false.

- [ ] **Step 2: Run** `npx vitest run tests/domain/progression.test.ts` — Expected: FAIL (functions not exported).
- [ ] **Step 3: Implement** the functions in `progression.ts`. A list is used only when `equipment === SINGLE_DUMBBELL_EQUIPMENT` and it holds at least one value; otherwise `± loadStep(equipment)`, rounded to 0,01, never below one step (as `Stepper` does today). `suggestLoad` returns `atMax: true` only when the last session is validated and no list value is above its load.
- [ ] **Step 4: Run** the same command — Expected: PASS.
- [ ] **Step 5: Commit** `feat: charges réelles de l'haltère dans la progression`.

### Task 2: Rep ranges and units in every display

**Files:**
- Modify: `src/features/session/types.ts`, `src/features/session/exerciseText.ts`, `src/features/today/useTodayModel.ts`, `src/lib/domain/today.ts`, `src/features/browse/TrainingDetail.tsx`, `src/features/session/FinishedCard.tsx` (unit only)
- Test: `tests/features/session/exerciseText.test.ts` (new), `tests/features/today/useTodayModel.test.ts`, `tests/domain/today.test.ts`

**Interfaces:**
- Consumes: `loadUnitOf`, `isDumbbell` (task 1).
- Produces: `ProgramExercise` gains `slug?: string` and `targetRepsMin?: number` (absent or equal to `targetReps` = no range). `exerciseText.ts` exports `repsRange(exercise: Pick<ProgramExercise, 'targetReps' | 'targetRepsMin'>, separator: string): string` (« 8-12 » / « 8 à 12 » / « 10 »).

- [ ] **Step 1: Write the failing tests**
  - `targetSentence` of `{ targetSets: 4, targetRepsMin: 8, targetReps: 12, unit: 'reps', note: null }` → `'4 séries de 8 à 12 répétitions'`; with note `'Par jambe'` → `'3 séries de 8 à 12 répétitions par jambe'`; seconds `30`–`45` → `'3 séries de 30 à 45 s'`; no `targetRepsMin` and `targetReps: 10` → `'4 séries de 10 répétitions'` (unchanged).
  - `targetShort` → `'4 × 8-12'`, `'3 × 30-45 s'`, and `'4 × 10'` without range.
  - `loadUnit` of an exercise with `equipment: 'Haltère'` → `'kg'`, with `'Haltères'` → `'kg par haltère'`.
  - Today model: next session line shows `'4 × 8-12'` and a `Haltère` load as `'14 kg'`; existing tests stay green.
- [ ] **Step 2: Run** `npx vitest run tests/features/session/exerciseText.test.ts tests/features/today tests/domain/today.test.ts` — Expected: new tests FAIL.
- [ ] **Step 3: Implement.** Replace every `equipment === DUMBBELL_EQUIPMENT ? 'kg par haltère' : 'kg'` (useTodayModel `loadOf`, today.ts, TrainingDetail `sessionLine` flag) by `loadUnitOf(equipment)`; `targetOf` in useTodayModel uses `repsRange(exercise, '-')`.
- [ ] **Step 4: Run** the same command, then `npx tsc -b` — Expected: PASS.
- [ ] **Step 5: Commit** `feat: fourchettes de répétitions et unité de l'haltère unique`.

### Task 3: Routines and program reading

**Files:**
- Create: `src/lib/domain/routines.ts`
- Modify: `src/features/session/types.ts`, `src/features/session/history.ts`, `src/features/session/sessionApi.ts`, `src/features/session/useSessionLog.ts`, `src/lib/database.types.ts`
- Test: `tests/domain/routines.test.ts` (new), `tests/features/session/history.test.ts`, `tests/features/session/sessionApi.test.ts`, `tests/features/session/useSessionLog.test.ts`

**Interfaces:**
- Consumes: `suggestLoad` (task 1).
- Produces:
  - `src/lib/domain/routines.ts`: `type RoutineStep = { label: string; dose: string; guide: string | null }`, `type Routine = { minutes: number; steps: RoutineStep[] }`, `parseRoutine(value: unknown): Routine | null`.
  - `ProgramDay` gains `warmup?: Routine | null`, `cooldown?: Routine | null`, `dumbbellLoads?: number[]`.
  - `ProgramExercise` gains `progressionCue?: ProgressionCue | null` with `type ProgressionCue = 'dumbbell-max' | 'bodyweight-top'` exported from `src/features/session/types.ts`: `'dumbbell-max'` when the last session is validated at the dumbbell's heaviest load (`suggestLoad(...).atMax`), `'bodyweight-top'` when the exercise has `tracksLoad: false` and its last session is validated.
  - `history.ts`: `LoadHistoryEntry` (in `progression.ts`) gains `totalReps?: number` (sum of the session's reps); `summarizeHistory(sets, targets, options?: { includeBodyweight?: boolean })` — with `includeBodyweight`, a session whose sets all have `loadKg: null` gives an entry with `load: 0`; without it (review, Parcourir), unchanged. `fetchLoadHistory` passes `includeBodyweight: true`; `useSessionLog` never computes `suggestedLoad`/`lastLoad` from such entries for a `tracksLoad: false` exercise (both stay `null`).
  - `sessionApi.ts`: `fetchDumbbellLoads(): Promise<number[]>` (reads `profile.dumbbell_loads`; a missing row gives `[]`); `readProgramDay` also selects `warmup, cooldown` on the day and `slug` and `target_reps_min` on exercises.
  - `database.types.ts`: `profile.dumbbell_loads: number[]`, `profile.available_equipment: string[] | null`, `program_days.warmup: Json | null`, `program_days.cooldown: Json | null` (Row, Insert optional, Update optional).

- [ ] **Step 1: Write the failing tests**
  - `parseRoutine({ minutes: 5, steps: [{ label: 'Jumping jacks', dose: '1 min', guide: null }] })` returns it; `parseRoutine(null)`, `parseRoutine({})`, `parseRoutine({ minutes: 5, steps: [] })`, `parseRoutine('x')`, `parseRoutine({ minutes: 0, steps: [valid] })` → `null`; a step without `label` or with `guide: 3` is dropped, the valid ones stay; trimmed empty `label` is dropped; `dose` missing becomes `''`.
  - sessionApi: the day read maps `warmup`/`cooldown` through `parseRoutine`, `slug` and `targetRepsMin` from the row; `fetchDumbbellLoads` returns the numbers sorted ascending.
  - history: `totalReps` is the sum of the session's reps; without the option a bodyweight-only session gives no entry (unchanged); with `includeBodyweight` it gives `{ load: 0, allRepsCompleted, totalReps }`.
  - useSessionLog: with dumbbell loads `[2, 4, …, 20]` and a validated last session at 12 kg on a `Haltère` exercise, `day.exercises[0].suggestedLoad` is 14 and `day.dumbbellLoads` is the list; at 20 kg, `suggestedLoad` is null and `progressionCue` is `'dumbbell-max'`; a load fixed by an accepted proposal (`targetLoadKg`) still wins; a bodyweight exercise whose last session has every set at the top gets `'bodyweight-top'`, `lastLoad` and `suggestedLoad` null; one set short gives no cue.
- [ ] **Step 2: Run** `npx vitest run tests/domain/routines.test.ts tests/features/session/sessionApi.test.ts tests/features/session/useSessionLog.test.ts` — Expected: new tests FAIL.
- [ ] **Step 3: Implement.** `useSessionLog`'s `load()` reads `api.fetchDumbbellLoads()` in the same `Promise.all` as the program day and the sets (a failed read fails the load like the others do); `suggestedLoad` comes from `suggestLoad(past, exercise.equipment, loads).load`. Update the fakes in `tests/features/fakePostgrest.ts` and the session mocks where a new query needs an answer.
- [ ] **Step 4: Run** the same command, then the whole `npx vitest run tests/features/session` — Expected: PASS.
- [ ] **Step 5: Commit** `feat: échauffement, retour au calme et charges de l'haltère lus avec le programme`.

### Task 4: Load stepper on real dumbbell loads

**Files:**
- Modify: `src/features/session/Stepper.tsx`, `src/features/session/SessionMode.tsx`, `src/features/session/EditSetSheet.tsx`
- Test: `tests/features/session/SessionMode.test.tsx`, `tests/features/session/EditSetSheet.test.tsx` (create if absent)

**Interfaces:**
- Consumes: `stepLoad`, `loadUnitOf` (task 1); `ProgramDay.dumbbellLoads`, `ProgramExercise.progressionCue` (task 3).
- Produces: `Stepper` accepts `next?: (value: number | null, direction: 1 | -1) => number | null`; when given it replaces `± step`. `EditSetSheet` takes `next` the same way instead of relying on `step` for the load.

- [ ] **Step 1: Write the failing tests**
  - Session on a `Haltère` exercise with `dumbbellLoads: [2, 4, 6, 8, 10, 12, 14]` and starting load 12: « Augmenter la charge » shows 14, again stays 14; « Diminuer » from 14 shows 12; hint reads `charges de l'haltère`.
  - Same exercise with `dumbbellLoads: []`: + from 12 gives 14,5 and hint `par pas de 2,5 kg`.
  - `progressionCue: 'dumbbell-max'` with `lastLoad: 14`: the line `Haltère au maximum : descente en 4 secondes et pause de 2 secondes au point le plus dur.` is shown under « Dernière fois : 14 kg »; `'bodyweight-top'` on a bodyweight exercise shows `Haut de la fourchette atteint la dernière fois : passez à la variante « Plus dur » de la fiche.`; no line when the cue is null or missing.
  - EditSetSheet on that exercise steps through the list the same way.
- [ ] **Step 2: Run** `npx vitest run tests/features/session/SessionMode.test.tsx tests/features/session/EditSetSheet.test.tsx` — Expected: new tests FAIL.
- [ ] **Step 3: Implement.** In `SessionMode`, `next = (value, direction) => stepLoad(value, direction, current.equipment, day.dumbbellLoads ?? [])`; hint `charges de l'haltère` when `current.equipment === 'Haltère'` and the list is not empty, otherwise `par pas de ${formatNumber(step)} kg`.
- [ ] **Step 4: Run** the same command, then `npx vitest run tests/features/session` — Expected: PASS.
- [ ] **Step 5: Commit** `feat: réglage de la charge sur les paliers de l'haltère`.

### Task 5: Exercise guides and photos

**Files:**
- Create: `src/lib/domain/guides.ts`, `public/guides/*.webp` (90 files, prepared in the scratch folder `fedb/out`), `public/guides/LICENCE.txt`
- Test: `tests/domain/guides.test.ts`

**Interfaces:**
- Produces: `type Guide = { key: string; aliases: string[]; name: string; photos: { start: string; end: string }; photoNote: string | null; cues: string[] }`, `GUIDES: readonly Guide[]`, `guideFor(slugOrKey: string | null | undefined): Guide | null` (matches `key` or one of `aliases`). Photo paths are `/guides/<key>-debut.webp` and `/guides/<key>-fin.webp`. Aliases: `squat-goblet` ← `goblet-squat`; `rowing-un-bras` ← `rowing-haltere-un-bras`; `squat-bulgare` ← `split-squat-bulgare`; `curl-marteau-un-bras` ← `curl-marteau`; `sdt-roumain-haltere` ← `sdt-roumain-halteres`; `fentes-arriere-goblet` ← `fentes-arriere-halteres`.

- [ ] **Step 1: Write the failing tests**
  - Every guide has 3 or 4 cues, each a sentence ending with a period and under 120 characters; keys and aliases are unique across all guides; `guideFor('squat-goblet')?.name` is `'Goblet squat'` and `guideFor('goblet-squat')` is the same guide; `guideFor(null)` and `guideFor('inconnu')` are null.
  - Every photo path of every guide exists among `Object.keys(import.meta.glob('../../public/guides/*.webp'))` (paths mapped to `/guides/<file>`), and every webp file belongs to a guide (no orphan).
- [ ] **Step 2: Run** `npx vitest run tests/domain/guides.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement.** Copy the 90 webp files from the scratch folder `fedb/out`; write the 45 guides (one per file pair, keys = file names; the appendix of the spec says which are program exercises, alternatives, warm-up and cool-down moves) with French cues and the `photoNote` lines for photos that differ from how Brayan does it (kettlebell, two dumbbells, bench, barbell, stick). `LICENCE.txt` cites Free Exercise DB (github.com/yuhonas/free-exercise-db), Unlicense, and says the photos were resized and converted.
- [ ] **Step 4: Run** the same command and `npm run build` — Expected: PASS; `dist/guides/` holds the 90 files.
- [ ] **Step 5: Commit** `feat: fiches du mouvement (photos du domaine public et consignes)`.

### Task 6: « Voir le mouvement » sheet

**Files:**
- Create: `src/features/session/GuideSheet.tsx`
- Modify: `src/features/session/SessionMode.tsx`, `src/styles/components.css`
- Test: `tests/features/session/GuideSheet.test.tsx`, `tests/features/session/SessionMode.test.tsx`

**Interfaces:**
- Consumes: `guideFor` (task 5), `ProgramExercise.slug` (task 2), `Sheet` (`src/ui/Sheet.tsx`, `initialFocus="panel"`).
- Produces: `GuideSheet({ guide, onClose }: { guide: Guide; onClose(): void })`.

- [ ] **Step 1: Write the failing tests**
  - GuideSheet shows the guide name as the sheet title, images with alt `'Goblet squat, début du mouvement'` and `'Goblet squat, fin du mouvement'`, captions « Début » and « Fin », the cues as an ordered list, the photo note when present, and `Photos : Free Exercise DB, domaine public.`
  - With fake timers and motion allowed, the visible photo switches every 1 500 ms (the hidden one has `aria-hidden="true"`); with `matchMedia('(prefers-reduced-motion: reduce)')` matching, both photos are shown side by side and nothing changes after 3 000 ms.
  - SessionMode: the current exercise with `slug: 'goblet-squat'` shows the button « Voir le mouvement »; tapping it opens the sheet; an exercise without slug or with an unknown slug shows no button.
- [ ] **Step 2: Run** `npx vitest run tests/features/session/GuideSheet.test.tsx tests/features/session/SessionMode.test.tsx` — Expected: new tests FAIL.
- [ ] **Step 3: Implement.** Images `loading="lazy"`, `decoding="async"`, width 100 %, height auto; the cross-fade is CSS opacity driven by a `setInterval` cleared on unmount; no animation at all under reduced motion.
- [ ] **Step 4: Run** the same command — Expected: PASS.
- [ ] **Step 5: Commit** `feat: feuille « Voir le mouvement » en séance`.

### Task 7: Warm-up card and cool-down section

**Files:**
- Create: `src/features/session/RoutineChecklist.tsx`, `src/features/session/routineState.ts`
- Modify: `src/features/session/SessionMode.tsx`, `src/features/session/FinishedCard.tsx`, `src/styles/components.css`
- Test: `tests/features/session/RoutineChecklist.test.tsx`, `tests/features/session/routineState.test.ts`, `tests/features/session/SessionMode.test.tsx`

**Interfaces:**
- Consumes: `Routine` (task 3), `guideFor` and `GuideSheet` (tasks 5, 6).
- Produces:
  - `routineState.ts`: `type RoutineKind = 'warmup' | 'cooldown'`, `readRoutineState(day: string): { warmup: { checked: number[]; done: boolean }; cooldown: { checked: number[] } }`, `writeRoutineState(day: string, state): void` (key `suivi-sport:routine:<day>`, other days' keys removed, storage errors swallowed).
  - `RoutineChecklist({ title, routine, checked, onToggle, onShowGuide }: { title: string; routine: Routine; checked: number[]; onToggle(index: number): void; onShowGuide(guide: Guide): void })` — a heading `${title} · ${routine.minutes} min` and one real checkbox per step whose accessible name is `${label}, ${dose}`; a « Voir » button with accessible name `Voir le mouvement : ${label}` on steps whose guide exists.

- [ ] **Step 1: Write the failing tests**
  - routineState: write then read on `2026-12-17` returns the state; writing `2026-12-18` removes the `2026-12-17` key; a corrupted JSON value reads as empty; a throwing `localStorage` does not throw.
  - SessionMode, day with a warm-up and no set: the card « Échauffement · 5 min » is above the current exercise; checking a step survives a remount the same day; « Échauffement terminé » replaces the card by the line « Échauffement fait » with a button « Revoir » that reopens it; once a set exists the card is collapsed without any tap.
  - SessionMode, day without `warmup` (or `null`): no card, no line.
  - FinishedCard with a cool-down: section « Retour au calme · 4 min » with its checkboxes above « Revenir à Aujourd’hui »; without cool-down, unchanged.
  - Tapping « Voir le mouvement : Cercles de hanches » opens the GuideSheet of that guide.
- [ ] **Step 2: Run** `npx vitest run tests/features/session/RoutineChecklist.test.tsx tests/features/session/routineState.test.ts tests/features/session/SessionMode.test.tsx` — Expected: new tests FAIL.
- [ ] **Step 3: Implement.** Card styles reuse `.carte`; checkbox rows at least 44 px high, label text wraps, no fixed widths (large text up to 33 px).
- [ ] **Step 4: Run** `npx vitest run tests/features/session tests/styles` — Expected: PASS.
- [ ] **Step 5: Commit** `feat: échauffement et retour au calme à cocher en séance`.

### Task 8: Coach and weekly review know the home equipment

**Files:**
- Modify: `src/lib/domain/signals.ts`, `src/lib/domain/replacements.ts`, `src/features/chat/chatApi.ts`, `api/chat.ts`, `api/review.ts`, `api/_lib/expertise.ts`, `api/_lib/coachContext.ts`, `api/_lib/coachStore.ts`, `api/_lib/reviewStore.ts`, `api/_lib/guards.ts`
- Test: `tests/domain/signals.test.ts`, `tests/domain/replacements.test.ts`, `tests/api/guards.test.ts`, `tests/api/coachContext.test.ts`, `tests/api/coachStore.test.ts`, `tests/api/review.test.ts`, `tests/api/expertise.test.ts`, `tests/api/chat.test.ts`

**Interfaces:**
- Consumes: `stepLoad`, `SINGLE_DUMBBELL_EQUIPMENT` (task 1).
- Produces:
  - `replacementCandidates(slug, catalogue, availableEquipment?: readonly string[] | null)`: when a non-null list is given, candidates whose `equipment` is not in it are dropped (the listed alternatives too).
  - `ProgramExerciseInfo` gains `equipment: string`; `GuardContext` gains `dumbbellLoads: number[]` and `availableEquipment: string[] | null`.
  - Coach snapshot gains `equipment: { available: string[] | null; dumbbellLoads: number[] }`.

- [ ] **Step 1: Write the failing tests**
  - signals: three sessions at 12 kg, none validated, total reps 30, 31, 33 → no stagnation; 30, 30, 29 → stagnation (3 sessions); entries without `totalReps` behave as today.
  - replacements: with `['Haltère', 'Poids du corps']`, a `Machine` alternative and a same-group `Poulie` exercise are not proposed; without the list, today's result.
  - guards, `Haltère` exercise, loads `[2, 4, …, 20]`, last load 8: proposal 10 accepted (25 % but one step); 12 refused `load_not_on_dumbbell_step`; 9 refused `load_not_on_dumbbell_step`; with `[]`, today's 20 % rule applies. Replacement proposals respect `availableEquipment`.
  - coachContext: the text has `- Matériel : Haltère, Poids du corps ; charges de l’haltère : 2 à 20 kg (2, 4, 6, 8, 10, 12, 14, 16, 18, 20).` and, with a null list, no « Matériel » line.
  - chat and review prompts no longer contain `en salle`; they say `à la maison`; expertise states the double progression and the dumbbell maximum rule.
- [ ] **Step 2: Run** `npx vitest run tests/domain/replacements.test.ts tests/api` — Expected: new tests FAIL.
- [ ] **Step 3: Implement.** `coachStore` and `reviewStore` read `dumbbell_loads, available_equipment` with the existing profile query; `chatApi.fetchExerciseContext` reads `available_equipment` from `profile` and passes it to `replacementCandidates`.
- [ ] **Step 4: Run** the same command — Expected: PASS.
- [ ] **Step 5: Commit** `feat: le coach et le bilan connaissent le matériel de la maison`.

### Task 9: Migration 0009, schema part

**Files:**
- Create: `supabase/migrations/0009_maison.sql`
- Test: a local check in the scratch folder with PGlite (not committed): apply 0001 to 0009 on a stub `auth` schema, then run the cases below.

**Interfaces:**
- Produces: columns `profile.dumbbell_loads numeric(5,2)[] not null default '{}'` (check every element > 0), `profile.available_equipment text[]` (nullable), `program_days.warmup jsonb`, `program_days.cooldown jsonb` (nullable; check: null, or an object whose `steps` is a non-empty array and `minutes` a positive integer); `accept_proposal(uuid)` replaced.

- [ ] **Step 1: Write the check script** (scratch): users and a program with routines and an exercise at 8-12; a pending « volume » proposal to `{ sets: 4, reps: 15 }` older than 14 days of program; accept it; expect the new version's day to carry the same `warmup` and `cooldown`, and the exercise 4 × 11-15; a second case 3-5 to 4 gives 2-4; a check-constraint case: inserting `warmup = '{"minutes": 5, "steps": []}'` fails, `dumbbell_loads = '{0}'` fails.
- [ ] **Step 2: Run** the script on 0001–0008 plus an empty 0009 — Expected: FAIL (columns missing).
- [ ] **Step 3: Write** `0009_maison.sql`: columns with comments, then `create or replace function public.accept_proposal` identical to 0006 except the `program_days` copy includes `warmup, cooldown` and the « volume » branch sets `target_reps_min = greatest(1, reps - (target_reps_max - target_reps_min))` before `target_reps_max = reps`. Grants as in 0005.
- [ ] **Step 4: Run** the script — Expected: all cases PASS.
- [ ] **Step 5: Commit** `feat: base prête pour le programme maison (migration 0009, schéma)`.

### Task 10: Program version 2 (after Brayan's answers)

**Files:**
- Modify: `supabase/migrations/0009_maison.sql` (data block at the end), `src/lib/domain/guides.ts` if an exercise is added
- Test: the scratch PGlite script; `tests/domain/guides.test.ts`

**Interfaces:**
- Consumes: everything above.

- [ ] **Step 1: Extend the check script:** after the migration on a user with an active version 1, exactly one new active version exists, its 4 days carry routines that `parseRoutine` accepts (validate the JSON in the script against the same rules), every program exercise is `Haltère` or `Poids du corps`, every slug of the version has a guide, `profile.dumbbell_loads` and `available_equipment` hold the agreed values; running the migration body twice changes nothing.
- [ ] **Step 2: Run** — Expected: FAIL.
- [ ] **Step 3: Write** the data block: a `do $$ … $$` over users with an active program and no version whose note starts with `Programme maison`; new exercises `on conflict (user_id, slug) do nothing`; version `max + 1`, 4 days (weekday 1 to 4) with names, `warmup`, `cooldown`, exercises (sets, `target_reps_min`, `target_reps_max`, note « Par bras » / « Par jambe »); old version deactivated before the new one is activated; profile updated. Values: the doc's section « Lot 2 » as validated by Brayan.
- [ ] **Step 4: Run** the script and `npx vitest run tests/domain/guides.test.ts` — Expected: PASS.
- [ ] **Step 5: Commit** `feat: programme maison, version 2 (migration 0009, données)`.
