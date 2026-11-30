# Séance suivante — plan

> **Pour l'exécutant :** superpowers:executing-plans, en ligne. Chaque étape de test s'écrit et s'exécute avant le code.

**Objectif :** l'app propose toujours la séance suivante du programme, quel que soit le jour, avec un objectif de 2, puis 3, puis 4 séances par semaine.

**Architecture :** les calculs restent des fonctions pures dans `src/lib/domain` :
- `schedule.ts` : ordre des séances et objectifs de semaine ;
- `training.ts` : semaine en cours et séances par semaine ;
- `signals.ts` : assiduité ;
- `weeklyReview.ts` : tuile Séances du Bilan.

Les écrans ne font qu'afficher. Le mode séance choisit sa séance par l'ordre, plus par le jour de la semaine. La base ne change pas : `program_days.weekday` devient l'ordre des séances.

**Pile :** React 18, TypeScript, Vitest et Testing Library, Supabase JS.

**Conception :** `docs/superpowers/specs/2026-11-30-seance-suivante-design.md` (approuvée par Brayan le 30/11).

## Contraintes globales

- Calculs purs dans `src/lib/domain`, imports relatifs en `.js` (le serveur les charge en ESM).
- Aucune migration de base.
- Pas de commit sans demande de Brayan.
- Pas de mise en production sans son accord.
- Commandes shell préfixées par `rtk`.
- Fichiers écrits avec l'outil d'écriture.
- `api/` reste inchangé : l'action « séance manquée » de l'assistant est retirée par la session de l'IA.

## Points de vigilance

1. **Changement de version du programme.** Une séance passée pointe vers un jour d'une ancienne version. Son ordre (`programDayOrder`, le `weekday` de son jour) décide de la suite, pas son identifiant.
2. **Séance commencée aujourd'hui.** Elle garde sa séance, même si une autre a été faite plus tard dans l'ordre.
3. **Séances déclarées manquées.** Elles ne comptent ni pour la suite ni pour l'objectif.
4. **Avant toute séance.** La suite est le premier jour du programme ; l'objectif de la semaine en cours est celui de la semaine 1 ; les semaines passées n'ont rien de prévu.
5. **Programme vide.** Pas de séance suivante, objectif 0, aucune erreur.

---

### Tâche 1 : ordre des séances et objectif de semaine (`schedule.ts`)

Fichiers : `src/lib/domain/schedule.ts`, `tests/domain/schedule.test.ts`.

Produit :
- `WEEKLY_TARGETS = [{ throughWeek: 2, sessions: 2 }, { throughWeek: 4, sessions: 3 }]` ;
- `weeklyTarget(week: number, programDayCount: number): number`, plafonné au nombre de séances du programme ;
- `weekTarget(start: string | null, programDayCount: number, monday: string, today: string): number` : 0 pour une semaine finie avant `start`, celui de la semaine 1 pour la semaine en cours sans séance ;
- `type OrderedSession = SessionRecord & { programDayOrder: number | null }` ;
- `nextProgramDay<T extends { id: string; weekday: number }>(days: T[], sessions: OrderedSession[], today: string): T | null`.

Retirés : `RAMP_UP`, `plannedWeekdays`, `isPlannedDay`, `weekPlan`, `nextPlannedDay`.

Tests :
- « sans séance, la suite est la première séance du programme » ;
- « après chaque séance, la suivante dans l'ordre, puis on recommence » ;
- « une séance commencée aujourd'hui reste la séance du jour » ;
- « une séance déclarée manquée ne fait pas avancer l'ordre » ;
- « après un changement de version, l'ordre de l'ancienne séance décide de la suite » ;
- « programme vide : pas de séance suivante » ;
- « objectif : 2 en semaines 1 et 2, 3 en semaines 3 et 4, puis le programme entier » ;
- « une semaine finie avant la première séance n'a rien de prévu ; la semaine en cours, sans séance, vaut la semaine 1 ».

### Tâche 2 : semaine en cours, séances par semaine, Bilan et assiduité

Fichiers : `training.ts`, `signals.ts`, `weeklyReview.ts` et leurs tests dans `tests/domain/`.

Produit :
- `WeekDayState = 'faite' | 'aujourdhui' | 'libre'` ;
- `weekProgress(sessions, programWeekdays, today)` : les 7 jours de la semaine, avec `done` et `planned`, où `planned` est l'objectif ;
- `sessionsPerWeek(...)` : séances prévues = objectif de chaque semaine ;
- `weekStats` : la tuile Séances donne l'objectif de la semaine analysée ;
- `lowAdherence` : sur les deux dernières semaines complètes (lundi–dimanche), les séances faites comparées à la somme des objectifs. Seuil inchangé, `windowDays` vaut 14. Pas de signal sans deux semaines complètes de programme.

Les signatures gardent `programWeekdays` : seul leur nombre compte désormais (moins de remous dans les appelants et les tests).

Tests :
- « la semaine montre ses 7 jours, cochés les jours de séance, sans jour manqué » ;
- « séances par semaine : faites contre objectif » ;
- « le Bilan compte les séances contre l'objectif de la semaine » ;
- « assiduité : 3 séances sur 4 attendues en deux semaines passe ; 2 sur 4 déclenche » ;
- « assiduité : pas de signal avant deux semaines complètes ».

### Tâche 3 : Aujourd'hui

Fichiers : `src/lib/domain/today.ts`, `src/features/today/useTodayModel.ts`, `TodayView.tsx`, `cards/WeekPills.tsx`, `src/ui/weekdays.ts`, et les tests `tests/domain/today.test.ts` et `tests/features/today/*`.

Comportement :
- `TodayInput.plannedToday` devient `targetReached` ;
- `nextSession` n'a plus de jour ;
- statut : `premiere` sans aucune séance, `repos` si l'objectif est atteint, sinon `a-faire` ;
- titres :
  - « Première séance : bas du corps A » ;
  - « Prochaine séance : bas du corps B » ;
  - « Objectif de la semaine atteint », avec « Prochaine séance : … » ;
- action en `repos` : « Faire une séance en plus », en secondaire. Plus de `offTrack` ni de `firstLaunchRest` ;
- la bande montre 7 jours ; pastille Séance « À faire » ou « Repos ».

Tests :
- « sans séance, la carte propose la première séance du programme, n'importe quel jour » ;
- « la séance proposée est la suivante dans l'ordre, pas celle du jour de la semaine » ;
- « l'objectif atteint : titre, carte Semaine et séance en plus » ;
- « la bande de la semaine : 7 jours, les séances cochées » ;
- les tests existants sur la montée en charge et les jours non prévus sont adaptés ou retirés, chacun avec sa raison.

### Tâche 4 : mode séance

Fichiers : `src/features/session/sessionApi.ts`, `useSessionLog.ts`, `tests/features/session/useSessionLog.test.ts`.

- `fetchSessions()` lit aussi `program_days(weekday)` et rend `programDayOrder` ;
- nouvelle fonction `fetchProgramDayById(id)` ;
- `useSessionLog` choisit sa séance avec `nextProgramDay` (sessions et jours du programme lus en même temps que les séries). Le repli des anciennes séries en attente garde `fetchProgramDay(weekday)`.

Tests :
- « le mode séance ouvre la séance suivante du programme, quel que soit le jour » ;
- « une séance commencée aujourd'hui garde sa séance ».

### Tâche 5 : Parcourir et détail Entraînement

Fichiers : `useBrowseModel.ts`, `BrowsePage.tsx`, `TrainingDetail.tsx` et leurs tests.

- La tuile affiche « X sur N séances cette semaine », avec la bande de 7 jours.
- Le graphique compare les séances faites à l'objectif.

Test : « la tuile Entraînement compte les séances contre l'objectif, sur 7 jours ».

### Tâche 6 : fiche programme

`docs/programme-muscu-4j.md` : la montée en charge se dit en nombre de séances (2, 3, puis 4), dans l'ordre du programme, n'importe quel jour.

### Fin

- Suite complète, `tsc -b`, lint et build.
- Vérification visuelle en vraies données (Aujourd'hui, Parcourir, mode séance ouvert sans rien valider).
- Relecture par un relecteur neuf, puis une passe de corrections.
- Mise en production seulement avec l'accord de Brayan.
