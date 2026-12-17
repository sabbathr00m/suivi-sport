import { renderHook, waitFor } from '@testing-library/react'
import { beforeEach, expect, test, vi } from 'vitest'
import type { HealthData } from '../../../src/features/health/healthApi'
import type { ProgramDay, ProgramExercise } from '../../../src/features/session/types'
import type { HealthDay } from '../../../src/lib/domain/health'
import type { SessionRecord } from '../../../src/lib/domain/signals'
import { addDays } from '../../../src/lib/domain/week'
import { formatCount } from '../../../src/lib/format'

const hooks = vi.hoisted(() => ({
  useSessionLog: vi.fn(),
  useHealth: vi.fn(),
  useNutritionDay: vi.fn(),
  useMeasurements: vi.fn(),
  useProgram: vi.fn(),
  useReviewStatus: vi.fn(),
  fetchFirstNutritionDay: vi.fn(),
}))

vi.mock('../../../src/features/session/useSessionLog', () => ({ useSessionLog: hooks.useSessionLog }))
vi.mock('../../../src/features/health/useHealth', () => ({ useHealth: hooks.useHealth }))
vi.mock('../../../src/features/nutrition/useNutritionDay', () => ({ useNutritionDay: hooks.useNutritionDay }))
vi.mock('../../../src/features/measurements/useMeasurements', () => ({ useMeasurements: hooks.useMeasurements }))
vi.mock('../../../src/features/session/useProgram', () => ({ useProgram: hooks.useProgram }))
vi.mock('../../../src/features/review/useReviewStatus', () => ({ useReviewStatus: hooks.useReviewStatus }))
vi.mock('../../../src/features/nutrition/nutritionApi', () => ({
  fetchFirstNutritionDay: hooks.fetchFirstNutritionDay,
}))

import { buildTodayModel, useTodayModel, type TodaySources } from '../../../src/features/today/useTodayModel'

const DAYS = [
  { id: 'd1', weekday: 1, name: 'Bas du corps A', exerciseCount: 5 },
  { id: 'd2', weekday: 2, name: 'Haut du corps A', exerciseCount: 5 },
  { id: 'd3', weekday: 3, name: 'Bas du corps B', exerciseCount: 5 },
  { id: 'd4', weekday: 4, name: 'Haut du corps B', exerciseCount: 5 },
]

const exercise = (
  exerciseId: string,
  name: string,
  targetSets: number,
  targetReps: number,
  more: Partial<ProgramExercise> = {},
): ProgramExercise => ({
  exerciseId,
  name,
  position: 1,
  targetSets,
  targetReps,
  unit: 'reps',
  tracksLoad: true,
  note: null,
  lastLoad: null,
  suggestedLoad: null,
  equipment: 'Machine',
  ...more,
})

// Lundi : la séance de la maquette 4:2.
const MONDAY_A: ProgramDay = {
  id: 'd1',
  name: 'Bas du corps A',
  weekday: 1,
  exercises: [
    exercise('presse', 'Presse à cuisses', 4, 10, { lastLoad: 80, suggestedLoad: 82.5 }),
    exercise('leg-curl', 'Leg curl allongé', 3, 12, { lastLoad: 35 }),
    exercise('fentes', 'Fentes marchées haltères', 3, 10, { lastLoad: 12, note: 'Par jambe', equipment: 'Haltères' }),
    exercise('mollets', 'Mollets debout', 3, 15, { lastLoad: 37.5, suggestedLoad: 40 }),
    exercise('gainage', 'Gainage planche', 3, 40, {
      unit: 'seconds',
      tracksLoad: false,
      note: 'Secondes',
      equipment: 'Poids du corps',
    }),
  ],
}

const TUESDAY_A: ProgramDay = {
  id: 'd2',
  name: 'Haut du corps A',
  weekday: 2,
  exercises: [exercise('couche', 'Développé couché haltères', 4, 10, { equipment: 'Haltères' })],
}

// Programme commencé le lundi 26 octobre : le 30 novembre tombe en semaine 6, objectif de 4 séances.
// Dernière séance le 26 novembre, haut du corps B : la suivante est le bas du corps A.
const PAST: SessionRecord[] = [
  { day: '2026-10-26', programDayId: 'd1', status: 'done' },
  { day: '2026-11-25', programDayId: 'd3', status: 'done' },
  { day: '2026-11-26', programDayId: 'd4', status: 'done' },
]

const TODAY = '2026-11-30'

/** 28 jours d'habitude (57 bpm, 46 ms), puis 56 bpm et 44 ms les trois derniers jours ; les pas de la semaine. */
function watchDays(): HealthDay[] {
  const days: HealthDay[] = []
  for (let offset = 30; offset >= 0; offset--) {
    const day = addDays(TODAY, -offset)
    days.push({ day, metric: 'resting_hr', value: offset <= 2 ? 56 : 57 })
    days.push({ day, metric: 'hrv', value: offset <= 2 ? 44 : 46 })
  }
  ;[7820, 9150, 6400, 10200, 5100, 8400, 5250].forEach((value, index) =>
    days.push({ day: addDays(TODAY, index - 6), metric: 'steps', value }),
  )
  return days
}

const night = (day: string, asleepH: number) => ({
  night: day,
  asleepH,
  deepH: null,
  coreH: null,
  remH: null,
  awakeH: null,
  start: null,
  end: null,
})

const WATCH: HealthData = {
  daily: watchDays(),
  nights: [
    ...[1, 2, 3, 4, 5, 6, 7].map((offset) => night(addDays(TODAY, -offset), 7.25)),
    {
      night: TODAY,
      asleepH: 6.67,
      deepH: 1.07,
      coreH: 4.03,
      remH: 1.37,
      awakeH: 0.2,
      start: '2026-11-29T22:40:00Z',
      end: '2026-11-30T05:50:00Z',
    },
  ],
  lastSyncAt: '2026-11-30T07:12:00.000Z',
  // Heure de réception des pas, par jour : hier, renvoyé ce matin à 6 h 40, donc fini ; aujourd'hui,
  // envoyé à 8 h 12, encore partiel. Deux instants distincts : un jour ne prend jamais l'heure de l'autre.
  stepsReceivedAt: { '2026-11-29': '2026-11-30T05:40:00.000Z', '2026-11-30': '2026-11-30T07:12:00.000Z' },
}

const QUICK = [
  { label: 'Shaker', grams: 25 },
  { label: 'Skyr', grams: 15 },
]

const monday = (): TodaySources => ({
  today: TODAY,
  program: { days: DAYS, sessions: PAST },
  log: { day: MONDAY_A, sets: [] },
  health: WATCH,
  nutrition: { total: 64, target: 120, met: false, quickMeals: QUICK },
  measurements: { count: 3, lastWeighIn: { day: '2026-11-26', value: 92 } },
  review: { established: false, pendingProposals: 0, error: false },
  firstNutritionDay: '2026-11-20',
})

test('un lundi d’entraînement, d’après la maquette 4:2', () => {
  const model = buildTodayModel(monday())

  expect(model.dateLabel).toBe('Lundi 30 novembre')
  expect(model.status).toBe('a-faire')
  expect(model.headline).toEqual({
    title: 'Prochaine séance\u00a0: bas du corps A',
    subtitle: '5 exercices. Presse à cuisses : 82,5 kg proposés, vous avez validé vos 4 séries la dernière fois.',
  })
  expect(model.chips).toEqual({
    seance: 'À faire',
    proteines: '64 g',
    sommeil: '6 h 40',
    recuperation: 'Bonne',
    pas: '5 250',
  })
  expect(model.session).toMatchObject({
    card: 'seance',
    name: 'Bas du corps A',
    action: { label: 'Commencer la séance', kind: 'principal' },
    doneCount: 0,
    plannedCount: 4,
  })
  expect(model.session?.week).toEqual([
    { weekday: 1, letter: 'L', state: 'aujourdhui' },
      { weekday: 2, letter: 'M', state: 'libre' },
      { weekday: 3, letter: 'M', state: 'libre' },
      { weekday: 4, letter: 'J', state: 'libre' },
      { weekday: 5, letter: 'V', state: 'libre' },
      { weekday: 6, letter: 'S', state: 'libre' },
      { weekday: 7, letter: 'D', state: 'libre' },
  ])
  expect(model.session?.exercises).toEqual([
    { name: 'Presse à cuisses', target: '4 × 10', load: '82,5 kg', note: '+2,5 kg' },
    { name: 'Leg curl allongé', target: '3 × 12', load: '35 kg', note: 'comme la dernière fois' },
    { name: 'Fentes marchées haltères', target: '3 × 10 par jambe', load: '12 kg par haltère', note: 'comme la dernière fois' },
    { name: 'Mollets debout', target: '3 × 15', load: '40 kg', note: '+2,5 kg' },
    { name: 'Gainage planche', target: '3 × 40 s', load: 'poids du corps', note: '' },
  ])
  expect(model.protein).toEqual({
    total: 64,
    target: 120,
    floor: 100,
    quickMeals: QUICK,
    remaining: 'Encore 56 g pour la cible.',
    saveFailed: false,
    loaded: true,
  })
  expect(model.startSteps).toBeNull()
  expect(model.weighInDue).toBe(false)
  expect(model.syncLine).toBe('Montre synchronisée aujourd’hui à 8 h 12')
})

test('la nuit, la récupération et les pas', () => {
  const model = buildTodayModel(monday())

  expect(model.sleep).toEqual({
    title: 'Cette nuit',
    hours: 6.67,
    stages: [
      { key: 'eveil', label: 'Éveil', minutes: 12, display: '12 min' },
      { key: 'paradoxal', label: 'Paradoxal', minutes: 82, display: '1 h 22' },
      { key: 'leger', label: 'Léger', minutes: 242, display: '4 h 02' },
      { key: 'profond', label: 'Profond', minutes: 64, display: '1 h 04' },
    ],
    comparison: '35 min de moins que votre moyenne de la semaine (7 h 15).',
  })
  expect(model.recovery).toMatchObject({
    state: 'bonne',
    restingHr: { recent: 56, usual: 57 },
    hrv: { recent: 44, usual: 46 },
    sentence: 'Fréquence au repos 56 bpm et variabilité 44 ms, dans vos habitudes.',
  })
  // La journée en cours n'est pas finie : ses pas disent l'heure de l'envoi qui les a apportés.
  expect(model.steps).toMatchObject({ value: 5250, when: 'aujourd’hui', asOf: '8 h 12' })
  expect(model.sleep.title).toBe('Cette nuit')
  // Moyenne des six jours complets : la journée en cours n'est pas finie.
  expect(model.steps.average).toBe(7845)
  expect(model.steps.bars).toHaveLength(7)
  expect(model.steps.bars.at(-1)).toMatchObject({ label: 'L', value: 5250, muted: true, detail: 'lundi 30 novembre' })
  expect(model.steps.bars[0]).toMatchObject({ label: 'M', value: 7820, display: '7 820 pas' })
})

test('la séance proposée est la suivante dans l’ordre, pas celle du jour de la semaine', () => {
  // Vendredi 4 décembre : aucune séance n'est attachée au vendredi ; après le bas du corps A, le haut du corps A.
  const model = buildTodayModel({
    ...monday(),
    today: '2026-12-04',
    program: { days: DAYS, sessions: [{ day: '2026-11-30', programDayId: 'd1', status: 'done' }] },
    log: { day: TUESDAY_A, sets: [] },
  })

  expect(model.status).toBe('a-faire')
  expect(model.headline.title).toBe('Prochaine séance\u00a0: haut du corps A')
  expect(model.chips.seance).toBe('À faire')
  expect(model.session).toMatchObject({
    card: 'seance',
    name: 'Haut du corps A',
    action: { label: 'Commencer la séance', kind: 'principal' },
    doneCount: 1,
    plannedCount: 2,
  })
  expect(model.session?.week.map((day) => day.state)).toEqual([
    'faite',
    'libre',
    'libre',
    'libre',
    'aujourdhui',
    'libre',
    'libre',
  ])
})

test('l’objectif atteint : titre, carte Semaine et séance en plus', () => {
  // Jeudi 3 décembre, semaine 1 : deux séances faites sur deux.
  const model = buildTodayModel({
    ...monday(),
    today: '2026-12-03',
    program: {
      days: DAYS,
      sessions: [
        { day: '2026-11-30', programDayId: 'd1', status: 'done' },
        { day: '2026-12-02', programDayId: 'd2', status: 'done' },
      ],
    },
    log: { day: null, sets: [] },
  })

  expect(model.status).toBe('repos')
  expect(model.headline).toEqual({ title: 'Objectif de la semaine atteint', subtitle: 'Prochaine séance\u00a0: bas du corps B.' })
  expect(model.chips.seance).toBe('Repos')
  expect(model.session).toMatchObject({
    card: 'semaine',
    name: 'Bas du corps B',
    action: { label: 'Faire une séance en plus', kind: 'secondaire' },
    doneCount: 2,
    plannedCount: 2,
    exercises: [],
    next: 'Prochaine séance\u00a0: bas du corps B.',
  })
})

test('premier lancement un dimanche : la première séance du programme, tout de suite', () => {
  const model = buildTodayModel({
    ...monday(),
    today: '2026-11-29',
    program: { days: DAYS, sessions: [] },
    log: { day: null, sets: [] },
    nutrition: { total: 0, target: 120, met: false, quickMeals: [] },
    measurements: { count: 0, lastWeighIn: null },
    firstNutritionDay: null,
  })

  expect(model.status).toBe('premiere')
  expect(model.headline).toEqual({
    title: 'Première séance\u00a0: bas du corps A',
    subtitle: '5 exercices. La première fois, prenez des charges confortables : l’app proposera ensuite la progression.',
  })
  expect(model.chips.seance).toBe('À faire')
  expect(model.startSteps).toEqual([
    { id: 'repas', done: false },
    { id: 'pesee', done: false },
    { id: 'seance', done: false },
  ])
  expect(model.nextSessionHint).toBe('Bas du corps A, 5 exercices')
  // N'importe quel jour convient : la carte de séance est là, l'objectif est celui de la semaine 1.
  expect(model.session).toMatchObject({
    card: 'seance',
    name: 'Bas du corps A',
    action: { label: 'Commencer la séance', kind: 'principal' },
    doneCount: 0,
    plannedCount: 2,
  })
  expect(model.weighInDue).toBe(false)
  expect(model.reviewCard).toBeNull()
})

test('séance en cours, puis terminée dès que toutes les séries sont faites', () => {
  const sets = (exerciseId: string, count: number) => Array.from({ length: count }, () => ({ exerciseId }))
  const started = buildTodayModel({ ...monday(), log: { day: MONDAY_A, sets: [...sets('presse', 4), ...sets('leg-curl', 3)] } })

  expect(started.status).toBe('en-cours')
  expect(started.headline.subtitle).toBe('2 exercices sur 5. Reprenez où vous en étiez.')
  expect(started.session?.action).toEqual({ label: 'Reprendre la séance', kind: 'principal' })

  const all = MONDAY_A.exercises.flatMap((item) => sets(item.exerciseId, item.targetSets))
  const finished = buildTodayModel({ ...monday(), log: { day: MONDAY_A, sets: all } })

  expect(finished.status).toBe('terminee')
  expect(finished.headline.subtitle).toBe('16 séries enregistrées.')
  expect(finished.session?.action).toEqual({ label: 'Revoir la séance', kind: 'secondaire' })
})

test('séance arrêtée avant la fin : la reprendre', () => {
  const sets = (exerciseId: string, count: number) => Array.from({ length: count }, () => ({ exerciseId }))
  const model = buildTodayModel({
    ...monday(),
    log: { day: MONDAY_A, sets: [...sets('presse', 4), ...sets('leg-curl', 3)], ended: true },
  })

  expect(model.status).toBe('arretee')
  expect(model.headline).toEqual({ title: 'Séance arrêtée', subtitle: '2 exercices sur 5.' })
  expect(model.session?.action).toEqual({ label: 'Reprendre la séance', kind: 'principal' })
})

test('une séance déclarée manquée avant la séance suivante se fait comme une autre', () => {
  // L'assistant ne déclare plus de séance manquée : seule une ligne ancienne peut encore en porter l'état.
  const model = buildTodayModel({
    ...monday(),
    program: { days: DAYS, sessions: [...PAST, { day: TODAY, programDayId: 'd1', status: 'skipped' }] },
  })

  expect(model.status).toBe('a-faire')
  expect(model.session?.action).toEqual({ label: 'Commencer la séance', kind: 'principal' })
})

test('montre muette : aucun chiffre inventé', () => {
  const model = buildTodayModel({ ...monday(), health: null })

  expect(model.sleep).toEqual({ title: 'Cette nuit', hours: null, stages: null, comparison: null })
  expect(model.recovery.state).toBe('inconnue')
  expect(model.recovery.sentence).toBe('Pas assez de données.')
  expect(model.steps.value).toBeNull()
  expect(model.steps.asOf).toBeNull()
  expect(model.steps.average).toBeNull()
  expect(model.steps.bars.every((bar) => bar.value === null)).toBe(true)
  expect(model.chips).toMatchObject({ sommeil: '—', recuperation: '—', pas: '—' })
  expect(model.syncLine).toBe('Montre pas encore synchronisée')
})

test('la carte du bilan', () => {
  expect(buildTodayModel(monday()).reviewCard).toEqual({ kind: 'a-ouvrir' })
  expect(
    buildTodayModel({ ...monday(), review: { established: true, pendingProposals: 2, error: false } }).reviewCard,
  ).toEqual({ kind: 'a-decider', count: 2 })
  expect(
    buildTodayModel({ ...monday(), review: { established: true, pendingProposals: 0, error: false } }).reviewCard,
  ).toBeNull()
  // Statut du bilan illisible : rien n'est annoncé.
  expect(
    buildTodayModel({ ...monday(), review: { established: false, pendingProposals: 0, error: true } }).reviewCard,
  ).toBeNull()
})

test('la pesée de la semaine après 7 jours sans pesée', () => {
  expect(
    buildTodayModel({ ...monday(), measurements: { count: 3, lastWeighIn: { day: '2026-11-23', value: 92 } } }).weighInDue,
  ).toBe(true)
})

// Deux pesées par jour (11/12/2026) : quand la balance envoie le poids, il ne reste que le tour de taille.
const measured = (more: Partial<TodaySources['measurements']>): TodaySources['measurements'] => ({
  count: 12,
  lastWeighIn: { day: '2026-11-30', value: 91.8 },
  lastWeighInDay: '2026-11-30',
  lastScaleDay: '2026-11-30',
  lastWaistDay: '2026-11-23',
  ...more,
})

test('la balance envoie le poids : la carte rappelle le tour de taille', () => {
  const model = buildTodayModel({ ...monday(), measurements: measured({}) })

  expect(model.weighInDue).toBe(true)
  expect(model.weighInKind).toBe('tour-de-taille')
})

test('tour de taille déjà mesuré cette semaine : pas de carte', () => {
  const model = buildTodayModel({ ...monday(), measurements: measured({ lastWaistDay: '2026-11-27' }) })

  expect(model.weighInDue).toBe(false)
})

test('balance muette depuis 7 jours : la pesée de la semaine revient', () => {
  const model = buildTodayModel({
    ...monday(),
    measurements: measured({
      lastWeighIn: { day: '2026-11-23', value: 92 },
      lastWeighInDay: '2026-11-23',
      lastScaleDay: '2026-11-23',
      lastWaistDay: '2026-11-27',
    }),
  })

  expect(model.weighInDue).toBe(true)
  expect(model.weighInKind).toBe('pesee')
})

test('sans balance, une pesée saisie le soir compte pour la semaine', () => {
  // Dernière pesée du matin il y a 7 jours, mais une pesée du soir et un tour de taille hier.
  const model = buildTodayModel({
    ...monday(),
    measurements: measured({
      lastWeighIn: { day: '2026-11-23', value: 92 },
      lastWeighInDay: '2026-11-29',
      lastScaleDay: null,
      lastWaistDay: '2026-11-29',
    }),
  })

  expect(model.weighInDue).toBe(false)
})

// Hook complet, sources simulées : programme du lundi au jeudi, première séance le 30/11, nous sommes le 01/12.
const tuesday = new Date('2026-12-01T09:00:00Z')

beforeEach(() => {
  Object.values(hooks).forEach((fn) => fn.mockReset())
  hooks.useSessionLog.mockReturnValue({ loading: false, error: false, reload: vi.fn(), day: TUESDAY_A, sets: [] })
  hooks.useHealth.mockReturnValue({ loading: false, error: false, data: WATCH, reload: vi.fn() })
  hooks.useNutritionDay.mockReturnValue({
    loading: false,
    loadFailed: false,
    retry: vi.fn(),
    total: 0,
    target: 120,
    met: false,
    quickMeals: QUICK,
    addMeal: vi.fn(),
  })
  hooks.useMeasurements.mockReturnValue({ loading: false, error: null, measurements: [], weighIns: [], lastWeighIn: null })
  hooks.useProgram.mockReturnValue({
    loading: false,
    error: false,
    days: DAYS,
    sessions: [{ day: '2026-11-30', programDayId: 'd1', status: 'done' }],
    reload: vi.fn(),
  })
  hooks.useReviewStatus.mockReturnValue({ loading: false, error: false, established: false, pendingProposals: 0, reload: vi.fn() })
  hooks.fetchFirstNutritionDay.mockResolvedValue(null)
})

test('le hook transmet les jours repères des mesures : la carte devient le rappel du tour de taille', async () => {
  hooks.useMeasurements.mockReturnValue({
    loading: false,
    error: null,
    measurements: [],
    weighIns: [{ day: '2026-12-01', value: 91.8 }],
    lastWeighIn: { day: '2026-12-01', value: 91.8 },
    lastWeighInDay: '2026-12-01',
    lastWaistDay: '2026-11-20',
    lastScaleDay: '2026-12-01',
    firstDay: '2026-11-20',
    count: 9,
  })

  const { result } = renderHook(() => useTodayModel(tuesday, false))

  await waitFor(() => expect(result.current.model).not.toBeNull())
  expect(result.current.model?.weighInDue).toBe(true)
  expect(result.current.model?.weighInKind).toBe('tour-de-taille')
  // Caché, l'écran ne relit pas les mesures au retour dans l'app (contrat X1).
  expect(hooks.useMeasurements).toHaveBeenLastCalledWith(tuesday, false)
})

test('le modèle suit l’ordre du programme et l’objectif de la semaine', async () => {
  const { result } = renderHook(() => useTodayModel(tuesday))

  await waitFor(() => expect(result.current.model).not.toBeNull())
  // Mardi, semaine 1 : une séance sur deux, la suivante est le haut du corps A.
  expect(result.current.model?.status).toBe('a-faire')
  expect(result.current.model?.headline.title).toBe('Prochaine séance\u00a0: haut du corps A')
  expect(result.current.model?.session).toMatchObject({ doneCount: 1, plannedCount: 2 })
})

test('une journée de repas pas encore lue passe dans le modèle : la carte grise ses ajouts', async () => {
  hooks.useNutritionDay.mockReturnValue({
    loading: false,
    loadFailed: true,
    loaded: false,
    retry: vi.fn(),
    total: 0,
    target: 0,
    met: true,
    quickMeals: QUICK,
    addMeal: vi.fn(),
  })

  const { result } = renderHook(() => useTodayModel(tuesday))

  await waitFor(() => expect(result.current.model).not.toBeNull())
  expect(result.current.model?.protein.loaded).toBe(false)
  expect(buildTodayModel(monday()).protein.loaded).toBe(true)
})

test('tant qu’une source se charge pour la première fois, pas de modèle', () => {
  hooks.useHealth.mockReturnValue({ loading: true, error: false, data: null, reload: vi.fn() })

  const { result } = renderHook(() => useTodayModel(tuesday))

  expect(result.current.model).toBeNull()
})

test('cachée (sous le mode séance, un détail ou un autre onglet), Aujourd’hui ne relit pas la montre au retour dans l’app', async () => {
  const { result } = renderHook(() => useTodayModel(tuesday, false))

  await waitFor(() => expect(result.current.model).not.toBeNull())
  expect(hooks.useHealth).toHaveBeenLastCalledWith(tuesday, false)
})

test('une source illisible est signalée, le reste s’affiche', async () => {
  hooks.useHealth.mockReturnValue({ loading: false, error: true, data: null, reload: vi.fn() })

  const { result } = renderHook(() => useTodayModel(tuesday))

  await waitFor(() => expect(result.current.model).not.toBeNull())
  expect(result.current.incomplete).toBe(true)
})

test('la montre n’a pas encore envoyé la journée : les pas d’hier et la nuit d’avant, nommés', () => {
  const lagging: HealthData = {
    ...WATCH,
    daily: WATCH.daily.filter((entry) => entry.day !== TODAY),
    // La dernière nuit reçue finit le samedi 28 : celle du 29 et celle du 30 manquent.
    nights: WATCH.nights.filter((entry) => entry.night <= addDays(TODAY, -2)),
    // Hier, renvoyé après minuit : la journée est finie en base, ses pas n'ont pas d'heure.
    stepsReceivedAt: { '2026-11-29': '2026-11-30T05:40:00.000Z' },
  }

  const model = buildTodayModel({ ...monday(), health: lagging })

  expect(model.steps).toMatchObject({ value: 8400, when: 'hier', asOf: null })
  expect(model.chips.pas).toBe(formatCount(8400))
  expect(model.sleep).toMatchObject({ title: 'Nuit du 27 au 28 novembre', hours: 7.25 })
  // La récupération et sa pastille ne lisent que la nuit qui vient de finir.
  expect(model.chips.sommeil).toBe('—')
  expect(model.recovery.lastNightH).toBeNull()
})

test('hier pas encore renvoyé depuis minuit : ses pas portent l’heure de leur dernier envoi', () => {
  const lagging: HealthData = {
    ...WATCH,
    daily: WATCH.daily.filter((entry) => entry.day !== TODAY),
    // Dernier envoi hier à 22 h 10 : la fin de soirée peut encore manquer.
    stepsReceivedAt: { '2026-11-29': '2026-11-29T21:10:00.000Z' },
  }

  expect(buildTodayModel({ ...monday(), health: lagging }).steps).toMatchObject({
    value: 8400,
    when: 'hier',
    asOf: '22 h 10',
  })
})

test('l’heure des pas du jour est celle de l’envoi qui les a apportés, pas celle du dernier envoi', () => {
  // « Mesures » (les 7 jours précédents) a envoyé à 14 h 30 sans rien apporter d'aujourd'hui.
  const model = buildTodayModel({
    ...monday(),
    health: {
      ...WATCH,
      lastSyncAt: '2026-11-30T13:30:00.000Z',
      stepsReceivedAt: { ...WATCH.stepsReceivedAt, [TODAY]: '2026-11-30T13:05:00.000Z' },
    },
  })

  expect(model.steps.asOf).toBe('14 h 05')
  expect(model.syncLine).toBe('Montre synchronisée aujourd’hui à 14 h 30')
})

test('une journée réécrite après minuit est finie, et une heure inconnue ne s’invente pas : pas d’heure', () => {
  // 0 h 20 le 1er décembre à Paris : l'envoi d'après minuit a porté le 30 en entier.
  const rewritten = buildTodayModel({
    ...monday(),
    health: { ...WATCH, stepsReceivedAt: { ...WATCH.stepsReceivedAt, [TODAY]: '2026-11-30T23:20:00.000Z' } },
  })
  const unknown = buildTodayModel({ ...monday(), health: { ...WATCH, stepsReceivedAt: {} } })

  expect(rewritten.steps).toMatchObject({ value: 5250, when: 'aujourd’hui', asOf: null })
  expect(unknown.steps).toMatchObject({ value: 5250, when: 'aujourd’hui', asOf: null })
})

test('après minuit, la lecture de la veille date encore les pas, devenus ceux d’hier', () => {
  // Lue le 30 à 22 h 30 : le 29, renvoyé le 30 à 6 h 40 ; le 30, envoyé à 22 h 10. L'app revient le
  // 1er décembre et garde cette lecture tant que celle du nouveau jour n'est pas arrivée.
  const evening: HealthData = {
    ...WATCH,
    stepsReceivedAt: { '2026-11-29': '2026-11-30T05:40:00.000Z', '2026-11-30': '2026-11-30T21:10:00.000Z' },
  }

  const model = buildTodayModel({ ...monday(), today: addDays(TODAY, 1), health: evening })

  expect(model.steps).toMatchObject({ value: 5250, when: 'hier', asOf: '22 h 10' })
})

test('une nuit de plus de deux jours ne passe plus pour la dernière', () => {
  const stale: HealthData = { ...WATCH, nights: WATCH.nights.filter((entry) => entry.night <= addDays(TODAY, -3)) }

  const model = buildTodayModel({ ...monday(), health: stale })

  expect(model.sleep).toMatchObject({ title: 'Cette nuit', hours: null })
})

test('des séries en attente se comptent, celles d’un jour précédent aussi', () => {
  const model = buildTodayModel({
    ...monday(),
    log: {
      day: MONDAY_A,
      sets: [
        { exerciseId: 'presse', sync: 'failed' },
        { exerciseId: 'presse', sync: 'synced' },
      ],
      queuedElsewhere: 2,
    },
  })

  expect(model.pendingSets).toBe(3)
})

test('premier lancement un mardi : la première séance du programme, pas celle du mardi', () => {
  const model = buildTodayModel({
    ...monday(),
    today: '2026-12-01',
    program: { days: DAYS, sessions: [] },
    log: { day: MONDAY_A, sets: [] },
    nutrition: { total: 0, target: 120, met: false, quickMeals: [] },
    measurements: { count: 0, lastWeighIn: null },
    firstNutritionDay: null,
  })

  expect(model.status).toBe('premiere')
  expect(model.headline.title).toBe('Première séance\u00a0: bas du corps A')
  expect(model.session).toMatchObject({
    card: 'seance',
    name: 'Bas du corps A',
    action: { label: 'Commencer la séance', kind: 'principal' },
  })
})

test('un enregistrement de protéines raté passe dans le modèle', () => {
  const model = buildTodayModel({ ...monday(), nutrition: { ...monday().nutrition, saveFailed: true } })

  expect(model.protein.saveFailed).toBe(true)
})

test('des séries d’un jour précédent parties, Aujourd’hui relit ses séances', async () => {
  const reload = vi.fn()
  hooks.useProgram.mockReturnValue({ loading: false, error: false, days: DAYS, sessions: [], reload })
  hooks.useSessionLog.mockReturnValue({
    loading: false,
    error: false,
    reload: vi.fn(),
    day: MONDAY_A,
    sets: [],
    earlierSent: 1,
  })

  renderHook(() => useTodayModel(tuesday))

  await waitFor(() => expect(reload).toHaveBeenCalled())
})

test('le titre et les exercices viennent de la même séance : celle chargée par le journal', () => {
  // Les séances lues par Aujourd'hui désignent le haut du corps A ; le journal, relu après l'envoi
  // de séries restées sur l'appareil, a chargé le bas du corps A : ses exercices sont à l'écran.
  const model = buildTodayModel({
    ...monday(),
    today: '2026-12-01',
    program: { days: DAYS, sessions: [{ day: '2026-11-30', programDayId: 'd1', status: 'done' }] },
    log: { day: MONDAY_A, sets: [] },
  })

  expect(model.headline.title).toBe('Prochaine séance\u00a0: bas du corps A')
  expect(model.session?.name).toBe('Bas du corps A')
})

test('pendant la séance, aujourd’hui se coche avec le décompte, même arrêtée', () => {
  const sets = (exerciseId: string, count: number) => Array.from({ length: count }, () => ({ exerciseId }))
  const started = buildTodayModel({ ...monday(), log: { day: MONDAY_A, sets: sets('presse', 2) } })

  expect(started.status).toBe('en-cours')
  expect(started.session?.doneCount).toBe(1)
  expect(started.session?.week[0].state).toBe('faite')

  const stopped = buildTodayModel({ ...monday(), log: { day: MONDAY_A, sets: sets('presse', 2), ended: true } })
  expect(stopped.status).toBe('arretee')
  expect(stopped.session?.week[0].state).toBe('faite')
})

test('programme maison : fourchette de répétitions et charge d’un haltère unique', () => {
  const home: ProgramDay = {
    ...MONDAY_A,
    exercises: [
      exercise('goblet', 'Goblet squat', 4, 12, { targetRepsMin: 8, lastLoad: 12, suggestedLoad: 14, equipment: 'Haltère' }),
      exercise('fentes', 'Fentes arrière', 3, 12, { targetRepsMin: 8, note: 'Par jambe', lastLoad: 10, equipment: 'Haltère' }),
      exercise('planche', 'Gainage planche', 3, 45, {
        targetRepsMin: 30,
        unit: 'seconds',
        tracksLoad: false,
        equipment: 'Poids du corps',
      }),
    ],
  }
  const model = buildTodayModel({ ...monday(), log: { day: home, sets: [] } })
  expect(model.session?.exercises).toEqual([
    { name: 'Goblet squat', target: '4 × 8-12', load: '14 kg', note: '+2 kg' },
    { name: 'Fentes arrière', target: '3 × 8-12 par jambe', load: '10 kg', note: 'comme la dernière fois' },
    { name: 'Gainage planche', target: '3 × 30-45 s', load: 'poids du corps', note: '' },
  ])
  expect(model.headline.subtitle).toBe(
    '3 exercices. Goblet squat : 14 kg proposés, vous avez validé vos 4 séries la dernière fois.',
  )
})
