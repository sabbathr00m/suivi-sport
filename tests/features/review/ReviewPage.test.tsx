import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import type { ReviewState } from '../../../src/features/review/useWeeklyReview'
import type { HealthStats } from '../../../src/lib/domain/health'
import type { Signal } from '../../../src/lib/domain/signals'
import type { WeekStats } from '../../../src/lib/domain/weeklyReview'

const hook = vi.hoisted(() => ({ value: null as unknown as ReviewState, enabled: [] as unknown[] }))
vi.mock('../../../src/features/review/useWeeklyReview', () => ({
  useWeeklyReview: (_date: Date, enabled: unknown) => {
    hook.enabled.push(enabled)
    return hook.value
  },
}))
// « Faire ma première pesée » enregistre par les mesures : seul leur accès au réseau est remplacé.
const measurements = vi.hoisted(() => ({ save: vi.fn() }))
vi.mock('../../../src/features/measurements/useMeasurements', () => ({
  useMeasurements: () => ({
    loading: false,
    error: null,
    measurements: [],
    weighIns: [],
    lastWeighIn: null,
    trendKgPerWeek: null,
    waist: { lastCm: null, deltaCm4Weeks: null },
    save: measurements.save,
    reload: vi.fn(),
  }),
}))

import { ReviewPage } from '../../../src/features/review/ReviewPage'

// Lundi 21 décembre 2026, 10 h à Paris : la semaine du bilan va du 14 au 20.
const date = new Date('2026-12-21T09:00:00Z')

const stats: WeekStats = {
  from: '2026-12-14',
  to: '2026-12-20',
  sessions: { done: 3, planned: 4 },
  protein: { daysMet: 4, daysLogged: 5, targetG: 120 },
  weight: { averageKg: 90.2, trendKgPerWeek: -0.26 },
  waist: { lastCm: 95, deltaCm4Weeks: -1 },
  health: null,
}

const stagnation: Signal = {
  kind: 'stagnation',
  detail: { slug: 'presse-cuisses', exercise: 'Presse à cuisses', loadKg: 40, sessions: 3, since: '2026-11-30' },
}

const rationale = 'Trois séances à 40 kg sans valider : redescendre à 36 kg pour reconstruire.'
const deload = {
  id: 'p1',
  kind: 'load' as const,
  target: 'presse-cuisses',
  change: { loadKg: 36 },
  rationale,
  status: 'pending' as const,
  proposedOn: '2026-12-21',
}

const accept = vi.fn()
const refuse = vi.fn()
const retryGeneration = vi.fn()
const establishNow = vi.fn()
const reload = vi.fn()
const onDiscuss = vi.fn()
const onOpenProfile = vi.fn()

function setHook(overrides: Partial<ReviewState> = {}) {
  hook.value = {
    loading: false,
    error: false,
    reload,
    empty: false,
    firstReviewOn: null,
    stats,
    weekWeighIn: 90.2,
    signals: [stagnation],
    names: { 'presse-cuisses': 'Presse à cuisses' },
    repSpans: {},
    proposals: [deload],
    generating: false,
    generationError: null,
    weekPassed: false,
    retryGeneration,
    commentary: [],
    established: false,
    sync: 'never',
    waitingForSync: false,
    establishNow,
    accept,
    refuse,
    ...overrides,
  }
}

beforeEach(() => {
  for (const fn of [accept, refuse, retryGeneration, establishNow, reload, onDiscuss, onOpenProfile, measurements.save]) fn.mockReset()
  hook.enabled.length = 0
  setHook()
})

afterEach(() => {
  vi.useRealTimers()
})

const show = (active = true) =>
  render(<ReviewPage date={date} active={active} onOpenProfile={onOpenProfile} onDiscuss={onDiscuss} />)

const proposalCard = () => screen.getByRole('region', { name: /Presse à cuisses/ })
const figures = () => screen.getByRole('region', { name: 'Chiffres de la semaine' })
const tile = (name: string) => within(figures()).getByRole('group', { name })

test('affiche séances réalisées, jours de cible protéines, pesée de la semaine et tour de taille', () => {
  show()

  expect(screen.getByText('Semaine du 14 au 20 décembre')).toBeInTheDocument()
  expect(tile('Séances')).toHaveTextContent('3 sur 4')
  expect(tile('Protéines')).toHaveTextContent('4 sur 5')
  expect(tile('Protéines')).toHaveTextContent('jours à la cible')
  expect(tile('Poids du matin')).toHaveTextContent('90,2 kg')
  expect(tile('Poids du matin')).toHaveTextContent('−0,26 kg par semaine')
  expect(tile('Tour de taille')).toHaveTextContent('95 cm')
  expect(tile('Tour de taille')).toHaveTextContent('−1 cm en 4 semaines')
})

test('sans pesée cette semaine, la tuile le dit', () => {
  setHook({ stats: { ...stats, weight: { averageKg: null, trendKgPerWeek: null } }, weekWeighIn: null })

  show()

  expect(tile('Poids du matin')).toHaveTextContent('Pas de pesée')
})

test('un historique vide affiche un état initial sans proposition', () => {
  setHook({ empty: true, signals: [], proposals: [] })

  show()

  expect(screen.getByRole('heading', { name: 'Votre premier bilan' })).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Accepter' })).not.toBeInTheDocument()
})

test('sans saisie, le premier bilan s’explique et propose la première pesée', async () => {
  const user = userEvent.setup()
  setHook({ empty: true, signals: [], proposals: [] })

  show()

  expect(
    screen.getByText(
      'Il arrivera une semaine après votre première saisie : une séance, des protéines ou une pesée. La lecture de l’IA et les propositions commenceront ce jour-là.',
    ),
  ).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Faire ma première pesée' }))
  expect(screen.getByRole('dialog', { name: 'Nouvelle mesure' })).toBeInTheDocument()
})

test('les signaux de la semaine sont traduits en points d’attention', () => {
  show()

  const points = screen.getByRole('region', { name: 'Points d’attention' })
  expect(within(points).getByText('Presse à cuisses : 3 séances de suite à 40 kg sans valider')).toBeInTheDocument()
})

test('un poids du matin qui ne baisse plus marque sa tuile', () => {
  const plateau: Signal = {
    kind: 'weight_plateau',
    detail: { slopeKgPerWeek: 0.05, weighIns: 18, from: '2026-11-23', to: '2026-12-20' },
  }
  setHook({ signals: [stagnation, plateau] })

  show()

  expect(within(tile('Poids du matin')).getByLabelText('À surveiller')).toBeInTheDocument()
  expect(within(tile('Tour de taille')).queryByLabelText('À surveiller')).not.toBeInTheDocument()
})

test('les signaux santé rejoignent les points d’attention', () => {
  const sleep: Signal = { kind: 'short_sleep', detail: { averageHours: 5.73, nightsMeasured: 3, shortNights: 3 } }
  setHook({ signals: [stagnation, sleep] })

  show()

  expect(screen.getByText('Sommeil : 5 h 44 par nuit en moyenne, 3 nuits sous 6 h')).toBeInTheDocument()
})

test('chaque proposition affiche sa catégorie, le changement en gros et son raisonnement', () => {
  show()

  expect(within(proposalCard()).getByRole('heading', { name: 'Passer à 36 kg' })).toBeInTheDocument()
  expect(within(proposalCard()).getByText(rationale)).toBeInTheDocument()
})

test('une cible de protéines dit d’où elle part', () => {
  setHook({
    proposals: [
      { ...deload, id: 'p2', kind: 'protein_target', target: 'protein_target', change: { grams: 110 } },
    ],
  })

  show()

  const card = screen.getByRole('region', { name: /Cible de protéines/ })
  expect(within(card).getByRole('heading', { name: 'Passer de 120 à 110 g par jour' })).toBeInTheDocument()
})

test('accepter et refuser transmettent la décision', async () => {
  const user = userEvent.setup()
  show()

  await user.click(within(proposalCard()).getByRole('button', { name: 'Accepter' }))
  await user.click(within(proposalCard()).getByRole('button', { name: 'Refuser' }))

  expect(accept).toHaveBeenCalledWith('p1')
  expect(refuse).toHaveBeenCalledWith('p1')
})

test('en discuter confie la proposition à l’assistant de l’app, avec son contexte', async () => {
  const user = userEvent.setup()
  show()

  await user.click(within(proposalCard()).getByRole('button', { name: 'En discuter' }))

  expect(onDiscuss).toHaveBeenCalledWith({
    kind: 'proposal',
    proposalId: 'p1',
    proposalKind: 'load',
    title: 'Charge de travail · Presse à cuisses : 36 kg',
    rationale,
  })
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
})

test('une proposition décidée affiche la décision au lieu des boutons', () => {
  setHook({ proposals: [{ ...deload, status: 'accepted' }] })

  show()

  expect(within(proposalCard()).getByText('Acceptée : nouvelle version du programme')).toBeInTheDocument()
  expect(within(proposalCard()).queryByRole('button', { name: 'Accepter' })).not.toBeInTheDocument()
})

test('une erreur de décision s’affiche sur la proposition', () => {
  setHook({ proposals: [{ ...deload, error: 'Le programme a changé il y a moins de deux semaines.' }] })

  show()

  expect(within(proposalCard()).getByRole('alert')).toHaveTextContent('deux semaines')
})

test('les propositions viennent avec leur nombre', () => {
  setHook({
    proposals: [deload, { ...deload, id: 'p3', target: 'hack-squat' }, { ...deload, id: 'p4', status: 'rejected' }],
  })

  show()

  const decide = screen.getByRole('region', { name: /À décider/ })
  expect(within(decide).getByText('2', { selector: '.pastille-nombre' })).toBeInTheDocument()
  expect(within(decide).getByText('Refusée')).toBeInTheDocument()
})

test('pendant l’analyse, un état d’attente s’affiche', () => {
  setHook({ generating: true, proposals: [] })

  show()

  expect(screen.getByText('Analyse de la semaine en cours…')).toBeInTheDocument()
})

test('sans proposition, la page le dit', () => {
  setHook({ proposals: [] })

  show()

  expect(screen.getByText('Aucun ajustement proposé cette semaine.')).toBeInTheDocument()
})

test('un échec de l’analyse est signalé sans masquer les chiffres', () => {
  setHook({ generationError: 'L’analyse n’a pas abouti. Réessayez plus tard.', proposals: [] })

  show()

  expect(screen.getByRole('alert')).toHaveTextContent('analyse')
  expect(figures()).toBeInTheDocument()
})

test('après un échec de l’analyse, un bouton la relance', async () => {
  const user = userEvent.setup()
  setHook({ generationError: 'L’analyse de la semaine n’a pas abouti.', proposals: [] })
  show()

  await user.click(screen.getByRole('button', { name: 'Relancer l’analyse' }))

  expect(retryGeneration).toHaveBeenCalledTimes(1)
})

const health: HealthStats = {
  steps: { averagePerDay: 7450, daysMeasured: 5, daysAtTarget: 3, target: 8000 },
  sleep: { averageHours: 6.67, nightsMeasured: 5, shortNights: 2 },
  restingHr: { averageBpm: 61, daysMeasured: 5, baselineBpm: 56 },
  hrv: { averageMs: 38, daysMeasured: 5, baselineMs: 45 },
  vo2max: { last: 41.2, delta8Weeks: 0.8 },
  workouts: [{ kind: 'Outdoor Walk', count: 2, minutes: 95 }],
  missingDays: 2,
  lastSyncAt: '2026-12-21T05:12:00Z',
}

const withHealth = (overrides: Partial<HealthStats> = {}, state: Partial<ReviewState> = {}) =>
  setHook({ stats: { ...stats, health: { ...health, ...overrides } }, sync: 'fresh', ...state })

test('affiche les chiffres de la montre', () => {
  withHealth()

  show()

  expect(tile('Pas')).toHaveTextContent('7 450')
  expect(tile('Pas')).toHaveTextContent('par jour · objectif 8 000')
  expect(tile('Sommeil')).toHaveTextContent('6 h 40')
  expect(tile('Sommeil')).toHaveTextContent('par nuit · 2 nuits sous 6 h')
  expect(tile('Fréquence au repos')).toHaveTextContent('61 bpm')
  expect(tile('Fréquence au repos')).toHaveTextContent('habitude 56')
  expect(tile('Variabilité')).toHaveTextContent('38 ms')
  expect(tile('Variabilité')).toHaveTextContent('habitude 45')
  expect(tile('Forme cardio (VO2 max)')).toHaveTextContent('41,2')
  expect(tile('Forme cardio (VO2 max)')).toHaveTextContent('+0,8 en 8 semaines')
  expect(figures()).toHaveTextContent('Activités de la montre : marche × 2 (1 h 35)')
  expect(screen.getByText('Montre synchronisée aujourd’hui à 6 h 12')).toBeInTheDocument()
})

test('signale les données incomplètes', () => {
  withHealth({ steps: { averagePerDay: 7450, daysMeasured: 3, daysAtTarget: 1, target: 8000 } })

  show()

  expect(tile('Pas')).toHaveTextContent('données incomplètes (3 jours mesurés)')
  expect(tile('Pas')).not.toHaveTextContent('7 450')
})

test('une tuile concernée par un signal porte l’alerte', () => {
  const deficit: Signal = {
    kind: 'protein_deficit',
    detail: { missedDays: 4, loggedDays: 7, windowDays: 7, averageProteinG: 98, targetG: 120 },
  }
  const steps: Signal = { kind: 'low_steps', detail: { averagePerDay: 7450, daysMeasured: 5, target: 8000 } }
  withHealth({}, { signals: [deficit, steps] })

  show()

  expect(within(tile('Protéines')).getByRole('img', { name: 'À surveiller' })).toBeInTheDocument()
  expect(within(tile('Pas')).getByRole('img', { name: 'À surveiller' })).toBeInTheDocument()
  expect(within(tile('Séances')).queryByRole('img', { name: 'À surveiller' })).not.toBeInTheDocument()
})

test('affiche la lecture de la semaine', () => {
  setHook({ commentary: ['Deux nuits courtes cette semaine.', 'Les pas restent sous l’objectif.'] })

  show()

  expect(screen.getByRole('heading', { name: 'Lecture de la semaine' })).toBeInTheDocument()
  expect(screen.getByText('Deux nuits courtes cette semaine.')).toBeInTheDocument()
  expect(screen.getByText('Les pas restent sous l’objectif.')).toBeInTheDocument()
})

test('sans commentaire, aucune lecture de la semaine', () => {
  show()

  expect(screen.queryByText('Lecture de la semaine')).not.toBeInTheDocument()
})

test('pendant l’attente, propose d’établir le bilan sans attendre', async () => {
  const user = userEvent.setup()
  setHook({ waitingForSync: true, sync: 'waiting', proposals: [] })

  show()

  const reading = screen.getByRole('region', { name: 'Lecture de la semaine' })
  expect(within(reading).getByText('En attente de la synchronisation de la montre…')).toBeInTheDocument()
  expect(screen.queryByText(/Analyse de la semaine/)).not.toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Établir le bilan sans attendre' }))
  expect(establishNow).toHaveBeenCalledTimes(1)
})

test('montre à jour depuis minuit mais pas les nuits : l’attente dit ce qui manque', () => {
  setHook({ waitingForSync: true, sync: 'fresh', proposals: [] })

  show()

  const reading = screen.getByRole('region', { name: 'Lecture de la semaine' })
  expect(within(reading).getByText('En attente des nuits de la montre (envoi « Mesures »)…')).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Établir le bilan sans attendre' })).toBeInTheDocument()
})

test('avertit quand la montre n’a rien envoyé depuis 2 jours', () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(date)
  withHealth({ lastSyncAt: '2026-12-19T08:00:00Z' }, { sync: 'stale' })

  show()

  expect(screen.getByRole('alert')).toHaveTextContent('La montre n’a rien envoyé depuis 2 jours.')
})

test('les jours sans envoi se comptent jusqu’à l’heure qu’il est, pas jusqu’à la date gardée pour la journée', () => {
  // L'app reprise lundi à 0 h 30 garde cette date toute la journée ; à 20 h, la montre se tait
  // depuis samedi 8 h, soit 60 h : 2 jours, pas 1.
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-21T19:00:00Z'))
  withHealth({ lastSyncAt: '2026-12-19T07:00:00Z' }, { sync: 'stale' })

  render(
    <ReviewPage date={new Date('2026-12-20T23:30:00Z')} active onOpenProfile={onOpenProfile} onDiscuss={onDiscuss} />,
  )

  expect(screen.getByRole('alert')).toHaveTextContent('La montre n’a rien envoyé depuis 2 jours.')
})

test('une montre arrêtée depuis 15 jours ne laisse qu’une ligne discrète', () => {
  withHealth({ lastSyncAt: '2026-12-06T08:00:00Z' }, { sync: 'stopped' })

  show()

  expect(screen.getByText('Montre : aucun envoi depuis le 06/12.')).toBeInTheDocument()
  expect(within(figures()).queryByRole('group', { name: 'Pas' })).not.toBeInTheDocument()
})

test('sans synchronisation, aucune ligne de la montre', () => {
  show()

  expect(screen.queryByText(/Montre/)).not.toBeInTheDocument()
  expect(within(figures()).queryByRole('group', { name: 'Pas' })).not.toBeInTheDocument()
})

test('la première semaine, la date du premier bilan est annoncée', () => {
  setHook({ empty: true, firstReviewOn: '2026-12-25', proposals: [] })

  show()

  expect(screen.getByText('Votre premier bilan arrivera le 25 décembre.')).toBeInTheDocument()
})

test('la montre s’affiche avant le premier bilan', () => {
  withHealth({}, { empty: true, signals: [], proposals: [] })

  show()

  expect(screen.getByRole('heading', { name: 'La semaine de votre montre' })).toBeInTheDocument()
  expect(screen.getByText('7 450')).toBeInTheDocument()
  expect(screen.getByText('Leurs chiffres s’ajouteront ici dès vos premières saisies.')).toBeInTheDocument()
})

test('un bilan établi sans commentaire dit que la lecture est indisponible', () => {
  setHook({ established: true, commentary: [] })

  show()

  const reading = screen.getByRole('region', { name: 'Lecture de la semaine' })
  expect(within(reading).getByText('Lecture indisponible cette semaine.')).toBeInTheDocument()
})

test('tant que le bilan n’est pas établi, aucune lecture n’est annoncée indisponible', () => {
  setHook({ established: false, commentary: [] })

  show()

  expect(screen.queryByText('Lecture indisponible cette semaine.')).not.toBeInTheDocument()
})

test('une nuit courte s’écrit au singulier', () => {
  const sleep: Signal = { kind: 'short_sleep', detail: { averageHours: 5.5, nightsMeasured: 6, shortNights: 1 } }
  setHook({ signals: [sleep] })

  show()

  expect(screen.getByText('Sommeil : 5 h 30 par nuit en moyenne, 1 nuit sous 6 h')).toBeInTheDocument()
})

test('l’onglet passe son état à la lecture du bilan : caché, pas d’analyse', () => {
  show(false)

  expect(hook.enabled.at(-1)).toBe(false)
})

test('chargement en échec : Réessayer', async () => {
  const user = userEvent.setup()
  setHook({ error: true })

  show()

  expect(screen.getByRole('alert')).toHaveTextContent('Chargement impossible. Vérifiez le réseau, puis réessayez.')
  await user.click(screen.getByRole('button', { name: 'Réessayer' }))
  expect(reload).toHaveBeenCalled()
})

test('un sommeil sous l’objectif sans nuit courte ne parle pas de « 0 nuit »', () => {
  const sleep: Signal = { kind: 'short_sleep', detail: { averageHours: 6.88, nightsMeasured: 7, shortNights: 0 } }
  setHook({ signals: [sleep] })

  show()

  expect(screen.getByText('Sommeil : 6 h 53 par nuit en moyenne, sous l’objectif de 7 h')).toBeInTheDocument()
})

test('la tuile de la pesée montre la pesée de la semaine, pas une moyenne', () => {
  // Deux pesées dans la semaine (84,6 puis 84,2) : leur moyenne, 84,4, n'a jamais été pesée.
  setHook({ stats: { ...stats, weight: { averageKg: 84.4, trendKgPerWeek: -0.4 } }, weekWeighIn: 84.2 })

  show()

  expect(tile('Poids du matin')).toHaveTextContent('84,2 kg')
  expect(tile('Poids du matin')).not.toHaveTextContent('84,4')
})

test('de retour sur l’onglet, le bilan se relit : une première pesée faite ailleurs s’y voit', () => {
  const view = show(false)

  view.rerender(<ReviewPage date={date} active onOpenProfile={onOpenProfile} onDiscuss={onDiscuss} />)

  expect(reload).toHaveBeenCalledTimes(1)
})

test('revenir sur l’onglet pendant l’analyse ne la relance pas : pas de second appel au modèle', () => {
  setHook({ generating: true })
  const view = show(false)

  view.rerender(<ReviewPage date={date} active onOpenProfile={onOpenProfile} onDiscuss={onDiscuss} />)

  expect(reload).not.toHaveBeenCalled()
})
