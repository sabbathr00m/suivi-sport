import { act, renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import type { ReviewData } from '../../../src/lib/domain/weeklyReview'

const api = vi.hoisted(() => ({
  fetchReviewData: vi.fn(),
  fetchProposals: vi.fn(),
  fetchReview: vi.fn(),
  requestReview: vi.fn(),
  acceptProposal: vi.fn(),
  refuseProposal: vi.fn(),
}))

vi.mock('../../../src/features/review/reviewApi', () => api)

import { useWeeklyReview } from '../../../src/features/review/useWeeklyReview'

// Lundi 21 décembre 2026, 10 h à Paris : la période va du 14 au 20.
const date = new Date('2026-12-21T09:00:00Z')

const empty: ReviewData = {
  today: '2026-12-21',
  programWeekdays: [1, 2, 3, 4],
  proteinTargetG: 120,
  sessions: [],
  exercises: [],
  nutrition: [],
  weighIns: [],
  waists: [],
}

const presseAt40 = ['2026-11-30', '2026-12-07', '2026-12-14'].map((day) => ({
  day,
  load: 40,
  allRepsCompleted: false,
}))

// Trois séances à 40 kg sans valider : une stagnation, de quoi demander un bilan.
const stagnating: ReviewData = {
  ...empty,
  sessions: presseAt40.map(({ day }) => ({ day, programDayId: 'd1', status: 'partial' as const })),
  exercises: [{ slug: 'presse-cuisses', name: 'Presse à cuisses', entries: presseAt40 }],
}

const names = { 'presse-cuisses': 'Presse à cuisses', 'hack-squat': 'Hack squat' }

const deload = {
  id: 'p1',
  kind: 'load' as const,
  target: 'presse-cuisses',
  change: { loadKg: 36 },
  rationale: 'Trois séances à 40 kg sans valider : redescendre à 36 kg pour reconstruire.',
  status: 'pending' as const,
  proposedOn: '2026-12-21',
}

const rejected = { kind: 'load', target: 'presse-cuisses', status: 'rejected' as const, proposedOn: '2026-11-30' }

beforeEach(() => {
  Object.values(api).forEach((fn) => fn.mockReset())
  api.fetchReviewData.mockResolvedValue({ data: stagnating, names })
  api.fetchProposals.mockResolvedValue({ pending: [], history: [] })
  api.fetchReview.mockResolvedValue(null)
  api.requestReview.mockResolvedValue({
    from: '2026-12-14',
    proposals: [deload],
    commentary: ['Séances tenues, protéines à surveiller.'],
  })
  api.acceptProposal.mockResolvedValue('accepted')
  api.refuseProposal.mockResolvedValue('rejected')
  // L'âge du dernier envoi de la montre se mesure à l'horloge : elle marque l'heure du test.
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(date)
})

afterEach(() => {
  vi.useRealTimers()
})

async function ready() {
  const view = renderHook(() => useWeeklyReview(date))
  await waitFor(() => expect(view.result.current.loading).toBe(false))
  await waitFor(() => expect(view.result.current.generating).toBe(false))
  return view
}

test('un historique vide donne un état initial, sans demander de bilan', async () => {
  api.fetchReviewData.mockResolvedValue({ data: empty, names })

  const { result } = await ready()

  expect(result.current.empty).toBe(true)
  expect(result.current.proposals).toEqual([])
  expect(api.requestReview).not.toHaveBeenCalled()
})

test('les chiffres de la période sont calculés à partir des données', async () => {
  const { result } = await ready()

  expect(result.current.stats).toMatchObject({
    from: '2026-12-14',
    to: '2026-12-20',
    sessions: { done: 1 },
  })
  expect(result.current.signals.map((signal) => signal.kind)).toContain('stagnation')
})

test('avec des signaux et sans bilan cette semaine, le bilan est demandé une fois', async () => {
  const { result } = await ready()

  expect(api.fetchReview).toHaveBeenCalledWith('2026-12-21')
  expect(api.requestReview).toHaveBeenCalledTimes(1)
  expect(api.requestReview).toHaveBeenCalledWith({
    signals: expect.arrayContaining([expect.objectContaining({ kind: 'stagnation' })]),
    summary: expect.objectContaining({ from: '2026-12-14', to: '2026-12-20' }),
  })
  expect(result.current.proposals).toEqual([deload])
})

test('un bilan déjà établi cette semaine n est pas redemandé', async () => {
  api.fetchReview.mockResolvedValue({ commentary: [] })
  api.fetchProposals.mockResolvedValue({ pending: [deload], history: [] })

  const { result } = await ready()

  expect(api.requestReview).not.toHaveBeenCalled()
  expect(result.current.proposals).toEqual([deload])
})

const quiet: ReviewData = {
  ...empty,
  // Plus d'une semaine de données, toutes à la cible : rien à signaler.
  nutrition: ['2026-12-10', '2026-12-18'].map((day) => ({
    day,
    proteinG: 130,
    targetMet: true,
    deviationDeclared: false,
  })),
}

const withSync = (lastSyncAt: string | null): ReviewData => ({
  ...stagnating,
  health: { daily: [], nights: [], workouts: [], lastSyncAt },
})

test('sans signal mais avec des données, le bilan est demandé pour le commentaire', async () => {
  api.fetchReviewData.mockResolvedValue({ data: quiet, names })

  const { result } = await ready()

  expect(result.current.empty).toBe(false)
  expect(result.current.signals).toEqual([])
  expect(api.requestReview).toHaveBeenCalledTimes(1)
})

test('sans aucune donnée sur la période, aucun bilan n est demandé', async () => {
  // Plus d'une semaine d'historique, mais rien dans la période du 14 au 20.
  const olderOnly: ReviewData = {
    ...empty,
    programWeekdays: [],
    nutrition: [{ day: '2026-12-01', proteinG: 130, targetMet: true, deviationDeclared: false }],
  }
  api.fetchReviewData.mockResolvedValue({ data: olderOnly, names })

  const { result } = await ready()

  expect(result.current.empty).toBe(false)
  expect(api.requestReview).not.toHaveBeenCalled()
})

test('le bilan attend la synchronisation du jour', async () => {
  api.fetchReviewData.mockResolvedValue({ data: withSync('2026-12-20T19:00:00Z'), names })

  const { result } = await ready()

  expect(result.current.sync).toBe('waiting')
  expect(result.current.waitingForSync).toBe(true)
  expect(api.requestReview).not.toHaveBeenCalled()
})

test('établir sans attendre lance la demande', async () => {
  api.fetchReviewData.mockResolvedValue({ data: withSync('2026-12-20T19:00:00Z'), names })
  const { result } = await ready()

  act(() => result.current.establishNow())

  await waitFor(() => expect(result.current.proposals).toEqual([deload]))
  expect(result.current.waitingForSync).toBe(false)
  expect(api.requestReview).toHaveBeenCalledTimes(1)
})

test('après 48 h sans envoi, le bilan n attend plus', async () => {
  api.fetchReviewData.mockResolvedValue({ data: withSync('2026-12-19T08:00:00Z'), names })

  const { result } = await ready()

  expect(result.current.sync).toBe('stale')
  expect(result.current.waitingForSync).toBe(false)
  expect(api.requestReview).toHaveBeenCalledTimes(1)
})

// Lundi 21 décembre, 10 h à Paris : « Mesures du jour » a envoyé à 9 h 05, « Mesures », qui porte
// les nuits, la veille à 8 h (11/12/2026).
const withHourlySync = (lastNightsSyncAt: string | null): ReviewData => ({
  ...stagnating,
  health: { daily: [], nights: [], workouts: [], lastSyncAt: '2026-12-21T08:05:00Z', lastNightsSyncAt },
})

test('« Mesures du jour » seule depuis minuit : le bilan attend les nuits, la montre se dit à jour', async () => {
  api.fetchReviewData.mockResolvedValue({ data: withHourlySync('2026-12-20T07:00:00Z'), names })

  const { result } = await ready()

  // La ligne de la montre lit le dernier envoi, de toute sorte : elle est à jour.
  expect(result.current.sync).toBe('fresh')
  expect(result.current.waitingForSync).toBe(true)
  expect(api.requestReview).not.toHaveBeenCalled()

  act(() => result.current.establishNow())

  await waitFor(() => expect(api.requestReview).toHaveBeenCalledTimes(1))
  expect(result.current.waitingForSync).toBe(false)
})

test('les nuits renvoyées depuis minuit, ou muettes depuis plus de 48 h : le bilan n’attend pas', async () => {
  api.fetchReviewData.mockResolvedValue({ data: withHourlySync('2026-12-21T07:00:00Z'), names })
  const first = await ready()
  expect(first.result.current.waitingForSync).toBe(false)
  expect(api.requestReview).toHaveBeenCalledTimes(1)
  first.unmount()

  api.requestReview.mockClear()
  api.fetchReviewData.mockResolvedValue({ data: withHourlySync('2026-12-19T07:00:00Z'), names })
  const second = await ready()
  expect(second.result.current.waitingForSync).toBe(false)
  expect(api.requestReview).toHaveBeenCalledTimes(1)
})

test('les 48 h se comptent jusqu’à l’heure qu’il est, pas jusqu’à la date gardée pour la journée', async () => {
  // L'app reprise lundi à 0 h 30 garde cette date toute la journée ; le Bilan s'ouvre à 20 h,
  // 60 h après le dernier envoi de la montre (samedi, 8 h à Paris).
  const resumedAt = new Date('2026-12-20T23:30:00Z')
  vi.setSystemTime(new Date('2026-12-21T19:00:00Z'))
  api.fetchReviewData.mockResolvedValue({ data: withSync('2026-12-19T07:00:00Z'), names })

  const { result } = renderHook(() => useWeeklyReview(resumedAt))
  await waitFor(() => expect(result.current.loading).toBe(false))
  await waitFor(() => expect(result.current.generating).toBe(false))

  expect(result.current.sync).toBe('stale')
  expect(result.current.waitingForSync).toBe(false)
  expect(api.requestReview).toHaveBeenCalledTimes(1)
})

test('le commentaire reçu est exposé', async () => {
  const { result } = await ready()

  expect(result.current.commentary).toEqual(['Séances tenues, protéines à surveiller.'])
})

test('un bilan déjà établi réaffiche son commentaire sans nouvelle demande', async () => {
  api.fetchReview.mockResolvedValue({ commentary: ['Deux nuits sous 6 h cette semaine.'] })

  const { result } = await ready()

  expect(result.current.commentary).toEqual(['Deux nuits sous 6 h cette semaine.'])
  expect(api.requestReview).not.toHaveBeenCalled()
})

test('accepter une proposition crée une nouvelle version de programme', async () => {
  const { result } = await ready()

  await act(() => result.current.accept('p1'))

  // Le versionnement se fait en base, d'un bloc (fonction accept_proposal).
  expect(api.acceptProposal).toHaveBeenCalledWith('p1')
  expect(result.current.proposals[0].status).toBe('accepted')
})

test('refuser une proposition ne modifie pas le programme', async () => {
  const { result } = await ready()

  await act(() => result.current.refuse('p1'))

  expect(api.refuseProposal).toHaveBeenCalledWith('p1')
  expect(api.acceptProposal).not.toHaveBeenCalled()
  expect(result.current.proposals[0].status).toBe('rejected')
})

test('une proposition refusée trois fois n est plus proposée', async () => {
  api.fetchReview.mockResolvedValue({ commentary: [] })
  api.fetchProposals.mockResolvedValue({ pending: [deload], history: [rejected, rejected, rejected] })

  const { result } = await ready()

  expect(result.current.proposals).toEqual([])
})

test('un versionnement refusé par la base est signalé sur la proposition', async () => {
  api.acceptProposal.mockRejectedValue(new Error('programme modifié il y a moins de deux semaines'))
  const { result } = await ready()

  await act(() => result.current.accept('p1'))

  expect(result.current.proposals[0]).toMatchObject({
    status: 'pending',
    error: expect.stringMatching(/deux semaines/),
  })
})

test('un échec de l analyse est signalé, les chiffres restent affichés', async () => {
  api.requestReview.mockRejectedValue(new Error('Bilan indisponible (502).'))

  const { result } = await ready()

  expect(result.current.generationError).toBeTruthy()
  expect(result.current.stats).not.toBeNull()
})

test('après un échec, l analyse se relance sans recharger la page, et l attente se voit tout de suite', async () => {
  api.requestReview.mockRejectedValueOnce(new Error('Bilan indisponible (502).'))
  const { result } = await ready()
  expect(result.current.generationError).toBeTruthy()

  act(() => result.current.retryGeneration())

  expect(result.current.loading).toBe(false)
  expect(result.current.generating).toBe(true)
  expect(result.current.generationError).toBeNull()
  await waitFor(() => expect(result.current.proposals).toEqual([deload]))
  expect(result.current.generating).toBe(false)
  expect(api.requestReview).toHaveBeenCalledTimes(2)
})

test('une analyse dont la réponse s’est perdue mais que le serveur a établie : la relecture montre le bilan sans l’échec', async () => {
  // L'app suspendue pendant l'analyse : la réponse se perd, le serveur a pourtant enregistré le bilan.
  api.requestReview.mockRejectedValue(new TypeError('Load failed'))
  const { result } = await ready()
  expect(result.current.generationError).not.toBeNull()

  api.fetchReview.mockResolvedValue({ commentary: ['Une séance sur quatre, la presse reste à 40 kg.'] })
  // De retour sur l'onglet Bilan, la page relit (useRefreshOnReturn).
  act(() => result.current.reload())

  await waitFor(() => expect(result.current.established).toBe(true))
  expect(result.current.commentary).toEqual(['Une séance sur quatre, la presse reste à 40 kg.'])
  expect(result.current.generationError).toBeNull()
  expect(api.requestReview).toHaveBeenCalledTimes(1)
})

test('si le chargement repart en pleine analyse, l indicateur d analyse ne reste pas allumé', async () => {
  api.requestReview.mockReturnValue(new Promise(() => {}))
  const { result } = renderHook(() => useWeeklyReview(date))
  await waitFor(() => expect(result.current.generating).toBe(true))

  // Entre-temps, le serveur a établi le bilan : le nouveau chargement ne le redemande pas.
  api.fetchReview.mockResolvedValue({ commentary: [] })
  act(() => result.current.reload())

  await waitFor(() => expect(result.current.loading).toBe(false))
  expect(result.current.generating).toBe(false)
})

test('une proposition restée sans réponse une semaine n est plus affichée', async () => {
  api.fetchReview.mockResolvedValue({ commentary: [] })
  api.fetchProposals.mockResolvedValue({ pending: [{ ...deload, proposedOn: '2026-12-14' }], history: [] })

  const { result } = await ready()

  expect(result.current.proposals).toEqual([])
})

test('pendant la première semaine de données, aucun bilan n est demandé', async () => {
  // Trois jours de protéines manquées, du 18 au 20 : un signal, mais trois jours de recul seulement.
  const firstDays: ReviewData = {
    ...empty,
    nutrition: ['2026-12-18', '2026-12-19', '2026-12-20'].map((day) => ({
      day,
      proteinG: 80,
      targetMet: false,
      deviationDeclared: false,
    })),
  }
  api.fetchReviewData.mockResolvedValue({ data: firstDays, names })

  const { result } = await ready()

  expect(result.current.signals.map((signal) => signal.kind)).toContain('protein_deficit')
  expect(api.requestReview).not.toHaveBeenCalled()
  expect(result.current.empty).toBe(true)
  expect(result.current.firstReviewOn).toBe('2026-12-25')
})

test('au retour dans l app, l attente de la synchronisation relance le chargement', async () => {
  api.fetchReviewData.mockResolvedValue({ data: withSync('2026-12-20T19:00:00Z'), names })
  const { result } = await ready()
  expect(result.current.waitingForSync).toBe(true)
  expect(api.fetchReviewData).toHaveBeenCalledTimes(1)

  api.fetchReviewData.mockResolvedValue({ data: withSync('2026-12-21T05:12:00Z'), names })
  act(() => {
    document.dispatchEvent(new Event('visibilitychange'))
  })

  await waitFor(() => expect(api.fetchReviewData).toHaveBeenCalledTimes(2))
  await waitFor(() => expect(result.current.waitingForSync).toBe(false))
  await waitFor(() => expect(api.requestReview).toHaveBeenCalledTimes(1))
})

test('onglet caché, l attente de la synchronisation ne relit rien à chaque retour dans l app', async () => {
  api.fetchReviewData.mockResolvedValue({ data: withSync('2026-12-20T19:00:00Z'), names })
  const view = renderHook(({ enabled }) => useWeeklyReview(date, enabled), { initialProps: { enabled: true } })
  await waitFor(() => expect(view.result.current.waitingForSync).toBe(true))
  const calls = api.fetchReviewData.mock.calls.length

  // Un autre onglet est affiché (ou le mode séance par-dessus) : le Bilan reste monté, caché.
  view.rerender({ enabled: false })
  act(() => {
    document.dispatchEvent(new Event('visibilitychange'))
  })
  await act(async () => {})
  expect(api.fetchReviewData).toHaveBeenCalledTimes(calls)

  // Affiché de nouveau, il regarde à chaque retour dans l'app si le chiffre du jour est arrivé.
  view.rerender({ enabled: true })
  act(() => {
    document.dispatchEvent(new Event('visibilitychange'))
  })
  await waitFor(() => expect(api.fetchReviewData).toHaveBeenCalledTimes(calls + 1))
})

test('sans attente, le retour dans l app ne recharge rien', async () => {
  await ready()
  const calls = api.fetchReviewData.mock.calls.length

  act(() => {
    document.dispatchEvent(new Event('visibilitychange'))
  })

  expect(api.fetchReviewData).toHaveBeenCalledTimes(calls)
})

test('le bilan est dit établi quand il existe déjà ou vient d être reçu', async () => {
  api.fetchReview.mockResolvedValue({ commentary: [] })
  const first = await ready()
  expect(first.result.current.established).toBe(true)

  api.fetchReview.mockResolvedValue(null)
  const second = await ready()
  expect(second.result.current.established).toBe(true)
})

test('onglet caché : jamais d’analyse', async () => {
  const { result } = renderHook(() => useWeeklyReview(date, false))

  await waitFor(() => expect(result.current.loading).toBe(false))

  expect(api.fetchReviewData).toHaveBeenCalled()
  expect(api.requestReview).not.toHaveBeenCalled()
  expect(result.current.generating).toBe(false)
  expect(result.current.stats).toMatchObject({ from: '2026-12-14', to: '2026-12-20' })
})

test('l’analyse part quand l’onglet s’affiche', async () => {
  const { result, rerender } = renderHook(({ enabled }) => useWeeklyReview(date, enabled), {
    initialProps: { enabled: false },
  })
  await waitFor(() => expect(result.current.loading).toBe(false))
  expect(api.requestReview).not.toHaveBeenCalled()

  rerender({ enabled: true })

  await waitFor(() => expect(api.requestReview).toHaveBeenCalledTimes(1))
  await waitFor(() => expect(result.current.proposals).toEqual([deload]))
})

test('la pesée de la semaine est la dernière de la période, jamais une moyenne', async () => {
  api.fetchReviewData.mockResolvedValue({
    data: {
      ...stagnating,
      weighIns: [
        { day: '2026-12-07', value: 85 },
        { day: '2026-12-14', value: 84.6 },
        { day: '2026-12-18', value: 84.2 },
      ],
    },
    names,
  })

  const { result } = await ready()

  expect(result.current.weekWeighIn).toBe(84.2)
  // Le résumé envoyé à l'analyse garde sa moyenne : rien ne change côté serveur.
  expect(result.current.stats?.weight.averageKg).toBe(84.4)
})

test('sans pesée dans la période, pas de pesée de la semaine', async () => {
  api.fetchReviewData.mockResolvedValue({ data: { ...stagnating, weighIns: [{ day: '2026-12-07', value: 85 }] }, names })

  const { result } = await ready()

  expect(result.current.weekWeighIn).toBeNull()
})
