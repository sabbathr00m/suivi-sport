// @vitest-environment node
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest'
import { z } from 'zod'
import { COACH_SHEET } from '../../api/_lib/expertise'
import type { GuardContext } from '../../api/_lib/guards'
import type { NewReview, ReviewRecord, ReviewStore, StoredProposal } from '../../api/_lib/reviewStore'
import type { Proposal } from '../../api/_lib/schemas'
import type { ProposalRecord } from '../../src/lib/domain/proposals'
import type { Signal } from '../../src/lib/domain/signals'
import type { WeekStats } from '../../src/lib/domain/weeklyReview'
import { fakeSupabaseAuth, post } from './fakeSupabaseAuth'

const anthropic = vi.hoisted(() => ({ callModel: vi.fn() }))
vi.mock('../../api/_lib/anthropic', () => anthropic)

const stores = vi.hoisted(() => ({ supabaseReviewStore: vi.fn(), tokens: [] as string[] }))
vi.mock('../../api/_lib/reviewStore', () => ({
  supabaseReviewStore: (token: string) => {
    stores.tokens.push(token)
    return stores.supabaseReviewStore(token)
  },
}))

import { POST } from '../../api/review'

// Lundi 21 décembre 2026, 10 h à Paris : bilan des 14–20 décembre.
const NOW = new Date('2026-12-21T09:00:00Z')

const stagnation: Signal = {
  kind: 'stagnation',
  detail: { slug: 'presse-cuisses', exercise: 'Presse à cuisses', loadKg: 40, sessions: 3, since: '2026-11-30' },
}

const summary: WeekStats = {
  from: '2026-12-14',
  to: '2026-12-20',
  sessions: { done: 3, planned: 4 },
  protein: { daysMet: 4, daysLogged: 6, targetG: 120 },
  weight: { averageKg: 90.2, trendKgPerWeek: -0.3 },
  waist: { lastCm: 95, deltaCm4Weeks: -1 },
  health: null,
}

const guard = (overrides: Partial<GuardContext> = {}): GuardContext => ({
  today: '2026-12-21',
  programSince: '2026-11-29',
  firstSessionDay: '2026-08-31',
  proteinTargetG: 120,
  program: [
    {
      slug: 'presse-cuisses',
      name: 'Presse à cuisses',
      muscleGroup: 'Quadriceps',
      equipment: 'Machine',
      tracksLoad: true,
      unit: 'reps',
      targetSets: 4,
      targetReps: 10,
      lastLoadKg: 40,
    },
  ],
  catalogue: [
    { slug: 'presse-cuisses', name: 'Presse à cuisses', muscleGroup: 'Quadriceps', equipment: 'Machine', alternativeSlugs: ['hack-squat'] },
    { slug: 'hack-squat', name: 'Hack squat', muscleGroup: 'Quadriceps', equipment: 'Machine', alternativeSlugs: [] },
  ],
  dumbbellLoads: [],
  availableEquipment: null,
  ...overrides,
})

const deload: Proposal = {
  kind: 'load',
  target: 'presse-cuisses',
  change: { loadKg: 36 },
  rationale: 'Trois séances à 40 kg sans valider : redescendre à 36 kg pour reconstruire.',
}

/** Base en mémoire qui tient le rôle de Supabase pour un utilisateur. */
function memoryStore(context: { guard?: GuardContext; history?: ProposalRecord[] } = {}) {
  const reviews: ReviewRecord[] = []
  const proposals: StoredProposal[] = []
  const store = {
    reviews,
    proposals,
    findReview: vi.fn(async (weekOf: string) => reviews.find((review) => review.weekOf === weekOf) ?? null),
    proposalsOf: vi.fn(async (reviewId: string) => proposals.filter((p) => p.reviewId === reviewId)),
    loadContext: vi.fn(async () => ({ guard: context.guard ?? guard(), history: context.history ?? [] })),
    saveReview: vi.fn(async (review: NewReview) => {
      const record = {
        id: `bilan-${reviews.length + 1}`,
        weekOf: review.weekOf,
        createdAt: NOW.toISOString(),
        commentary: review.commentary,
      }
      reviews.push(record)
      return record
    }),
    deleteReview: vi.fn(async (reviewId: string) => {
      const index = reviews.findIndex((review) => review.id === reviewId)
      if (index >= 0) reviews.splice(index, 1)
    }),
    insertProposals: vi.fn(async (reviewId: string, accepted: Proposal[]) => {
      const rows = accepted.map((proposal, i) => ({
        ...proposal,
        id: `proposition-${proposals.length + i + 1}`,
        status: 'pending' as const,
        reviewId,
        proposedOn: '2026-12-21',
      }))
      proposals.push(...rows)
      return rows
    }),
  } satisfies ReviewStore & Record<string, unknown>
  return store
}

const modelReply = (json: unknown, overrides: Record<string, unknown> = {}) => ({
  text: JSON.stringify(json),
  json,
  stopReason: 'end_turn',
  usage: { inputTokens: 2400, outputTokens: 900 },
  model: 'claude-sonnet-5-5',
  ...overrides,
})

let bearer: string
let store: ReturnType<typeof memoryStore>

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(NOW)
  const auth = await fakeSupabaseAuth()
  bearer = `Bearer ${await auth.sign()}`
})

afterAll(() => {
  vi.useRealTimers()
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

beforeEach(() => {
  vi.spyOn(console, 'info').mockImplementation(() => {})
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  anthropic.callModel.mockReset()
  anthropic.callModel.mockResolvedValue(modelReply({ commentary: [], proposals: [deload] }))
  store = memoryStore()
  stores.supabaseReviewStore.mockReset()
  stores.supabaseReviewStore.mockImplementation(() => store)
  stores.tokens.length = 0
})

async function review(body: unknown = { signals: [stagnation], summary }, authorization = bearer) {
  const response = await POST(post('/api/review', body, authorization))
  return { status: response.status, body: (await response.json()) as Record<string, any> }
}

test('/api/review répond 401 sans jeton, sans appel au modèle ni à la base', async () => {
  const response = await POST(post('/api/review', { signals: [stagnation], summary }))

  expect(response.status).toBe(401)
  expect(anthropic.callModel).not.toHaveBeenCalled()
  expect(stores.supabaseReviewStore).not.toHaveBeenCalled()
})

test('la base est interrogée avec le jeton de l appelant', async () => {
  await review()

  expect(`Bearer ${stores.tokens[0]}`).toBe(bearer)
})

test('le bilan interroge le palier deep avec les signaux et les chiffres de la semaine', async () => {
  await review()

  expect(anthropic.callModel).toHaveBeenCalledTimes(1)
  const [tier, request] = anthropic.callModel.mock.calls[0]
  expect(tier).toBe('deep')
  const sent = JSON.stringify(request)
  expect(sent).toContain('Presse à cuisses')
  expect(sent).toContain('40 kg')
  expect(sent).toContain('3 faites pour un objectif de 4')
})

test('assiduité et protéines se décrivent sur leurs semaines complètes, face à l objectif', async () => {
  const adherence: Signal = { kind: 'low_adherence', detail: { done: 3, planned: 6, rate: 0.5, windowDays: 14 } }
  const protein: Signal = {
    kind: 'protein_deficit',
    detail: { missedDays: 4, loggedDays: 6, windowDays: 7, averageProteinG: 104, targetG: 120 },
  }

  await review({ signals: [adherence, protein], summary })

  const [, request] = anthropic.callModel.mock.calls[0]
  const message = request.messages[0].content as string
  expect(message).toContain(
    'Assiduité faible : 3 séances faites pour un objectif de 6 sur les deux dernières semaines complètes (50 %).',
  )
  expect(message).toContain(
    'Déficit de protéines : cible de 120 g manquée 4 jours sur 6 saisis, sur la semaine du lundi au dimanche (moyenne 104 g).',
  )
})

test('le bilan s appuie sur la même fiche d expert que l assistant', async () => {
  await review()

  const [, request] = anthropic.callModel.mock.calls[0]
  expect(request.system).toContain(COACH_SHEET)
})

test('un signal santé est décrit au modèle avec ses chiffres', async () => {
  const sleep: Signal = {
    kind: 'short_sleep',
    detail: { averageHours: 5.73, nightsMeasured: 3, shortNights: 3 },
  }

  await review({ signals: [stagnation, sleep], summary })

  const [, request] = anthropic.callModel.mock.calls[0]
  expect(request.messages[0].content).toContain(
    'Sommeil court : 5,7 h par nuit en moyenne sur 3 nuits, dont 3 sous 6 h.',
  )
})

// Deux pesées par jour (11/12/2026) : le bilan lit le poids du matin, le soir n'y entre pas.
test.each([
  ['avec ses pesées', summary.weight, '90,2 kg ; tendance -0,3 kg par semaine.'],
  ['sans pesée', { averageKg: null, trendKgPerWeek: null }, 'pas de pesée du matin ; tendance inconnue.'],
])('les chiffres de la période nomment le poids du matin, %s', async (_label, weight, expected) => {
  await review({ signals: [stagnation], summary: { ...summary, weight } })

  const [, request] = anthropic.callModel.mock.calls[0]
  expect(request.messages[0].content).toContain(`- Poids du matin, moyenne de la période : ${expected}`)
})

test('le signal de plateau parle de pesées du matin', async () => {
  const plateau: Signal = {
    kind: 'weight_plateau',
    detail: { slopeKgPerWeek: 0.05, weighIns: 18, from: '2026-11-16', to: '2026-12-09' },
  }

  await review({ signals: [stagnation, plateau], summary })

  const [, request] = anthropic.callModel.mock.calls[0]
  expect(request.messages[0].content).toContain(
    'Poids du matin qui ne baisse plus : pente de 0,05 kg par semaine sur 18 pesées du matin, du 16 novembre 2026 au 9 décembre 2026.',
  )
})

test('un résumé santé hors bornes est refusé', async () => {
  const health = {
    steps: { averagePerDay: 1_000_000, daysMeasured: 5, daysAtTarget: 0, target: 8000 },
    sleep: { averageHours: null, nightsMeasured: 0, shortNights: 0 },
    restingHr: { averageBpm: null, daysMeasured: 0, baselineBpm: null },
    hrv: { averageMs: null, daysMeasured: 0, baselineMs: null },
    vo2max: { last: null, delta8Weeks: null },
    workouts: [],
    missingDays: 2,
    lastSyncAt: '2026-12-21T05:12:00Z',
  }

  const { status } = await review({ signals: [stagnation], summary: { ...summary, health } })

  expect(status).toBe(400)
  expect(anthropic.callModel).not.toHaveBeenCalled()
})

test('une proposition conforme est enregistrée et renvoyée', async () => {
  const { status, body } = await review()

  expect(status).toBe(200)
  expect(store.insertProposals).toHaveBeenCalledWith('bilan-1', [deload])
  expect(body.proposals).toMatchObject([{ id: 'proposition-1', kind: 'load', status: 'pending' }])
})

test('le bilan est enregistré avec ce qui a été envoyé et son coût', async () => {
  await review()

  expect(store.saveReview).toHaveBeenCalledWith(
    expect.objectContaining({
      weekOf: '2026-12-21',
      signals: [stagnation],
      summary,
      discarded: [],
      model: 'claude-sonnet-5-5',
      inputTokens: 2400,
      outputTokens: 900,
    }),
  )
})

test('une sortie de modèle hors schéma est écartée sans exception', async () => {
  const calories = { kind: 'calories', target: 'total', change: { kcal: 1500 }, rationale: 'Manger moins.' }
  anthropic.callModel.mockResolvedValue(modelReply({ commentary: [], proposals: [calories, deload] }))

  const { status, body } = await review()

  expect(status).toBe(200)
  expect(body.proposals).toHaveLength(1)
  expect(store.insertProposals).toHaveBeenCalledWith('bilan-1', [deload])
  expect(store.saveReview.mock.calls[0][0].discarded).toEqual([{ proposal: calories, reason: 'schema' }])
})

/** Raisonnement d'exactement `length` caractères. */
const rationaleOf = (length: number) => `${'Trois séances à 40 kg sans valider. '.repeat(60).slice(0, length - 1)}.`

test('un raisonnement de 2000 caractères est gardé avec sa proposition', async () => {
  const verbose = { ...deload, rationale: rationaleOf(2000) }
  anthropic.callModel.mockResolvedValue(modelReply({ commentary: [], proposals: [verbose] }))

  await review()

  expect(store.insertProposals).toHaveBeenCalledWith('bilan-1', [verbose])
  expect(store.saveReview.mock.calls[0][0].discarded).toEqual([])
})

test('au-delà de 2000 caractères, la proposition reste écartée', async () => {
  const runaway = { ...deload, rationale: rationaleOf(2001) }
  anthropic.callModel.mockResolvedValue(modelReply({ commentary: [], proposals: [runaway] }))

  await review()

  expect(store.insertProposals).not.toHaveBeenCalled()
  expect(store.saveReview.mock.calls[0][0].discarded).toEqual([{ proposal: runaway, reason: 'schema' }])
})

test('au plus trois propositions : le modèle en est prévenu, et la quatrième est écartée', async () => {
  const volume: Proposal = { ...deload, kind: 'volume', change: { sets: 3, reps: 12 } }
  const protein: Proposal = { ...deload, kind: 'protein_target', target: 'protein', change: { grams: 110 } }
  const swap: Proposal = { ...deload, kind: 'exercise_swap', change: { replacementSlug: 'hack-squat' } }
  anthropic.callModel.mockResolvedValue(modelReply({ commentary: [], proposals: [deload, volume, protein, swap] }))

  await review()

  const [, request] = anthropic.callModel.mock.calls[0]
  expect((z.toJSONSchema(request.schema) as any).properties.proposals.maxItems).toBe(3)
  expect(store.insertProposals).toHaveBeenCalledWith('bilan-1', [deload, volume, protein])
  expect(store.saveReview.mock.calls[0][0].discarded).toEqual([{ proposal: swap, reason: 'over_limit' }])
})

test('une sortie tronquée est écartée sans exception', async () => {
  anthropic.callModel.mockResolvedValue(
    modelReply(undefined, { text: '{"proposals": [{"kind": "lo', stopReason: 'max_tokens' }),
  )

  const { status, body } = await review()

  expect(status).toBe(200)
  expect(body.proposals).toEqual([])
  expect(store.insertProposals).not.toHaveBeenCalled()
  expect(store.saveReview.mock.calls[0][0].discarded).toEqual([
    { proposal: '{"proposals": [{"kind": "lo', reason: 'invalid_output:max_tokens' },
  ])
})

test('une proposition violant un garde-fou est refusée par le code, même argumentée', async () => {
  // Programme modifié le 16 décembre, il y a 5 jours : pas de nouveau changement avant le 30.
  store = memoryStore({ guard: guard({ programSince: '2026-12-16' }) })
  stores.supabaseReviewStore.mockImplementation(() => store)

  const { body } = await review()

  expect(body.proposals).toEqual([])
  expect(store.insertProposals).not.toHaveBeenCalled()
})

test('une proposition refusée est journalisée avec son motif', async () => {
  store = memoryStore({ guard: guard({ programSince: '2026-12-16' }) })
  stores.supabaseReviewStore.mockImplementation(() => store)

  await review()

  expect(store.saveReview.mock.calls[0][0].discarded).toEqual([
    { proposal: deload, reason: 'program_changed_recently' },
  ])
})

test('une proposition refusée trois fois n est plus jamais formulée', async () => {
  const rejected = { kind: 'load', target: 'presse-cuisses', status: 'rejected' as const, proposedOn: '2026-11-30' }
  store = memoryStore({ history: [rejected, rejected, rejected] })
  stores.supabaseReviewStore.mockImplementation(() => store)

  const { body } = await review()

  // Le modèle a été prévenu, et le code l'écarte quand même s'il la reformule.
  const [, request] = anthropic.callModel.mock.calls[0]
  expect(request.system).toContain('load:presse-cuisses')
  expect(body.proposals).toEqual([])
  expect(store.saveReview.mock.calls[0][0].discarded).toEqual([
    { proposal: deload, reason: 'refused_three_times' },
  ])
})

test('une proposition déjà en attente n est pas reformulée en double', async () => {
  store = memoryStore({
    history: [{ kind: 'load', target: 'presse-cuisses', status: 'pending', proposedOn: '2026-12-20' }],
  })
  stores.supabaseReviewStore.mockImplementation(() => store)

  const { body } = await review()

  expect(body.proposals).toEqual([])
  expect(store.saveReview.mock.calls[0][0].discarded).toEqual([
    { proposal: deload, reason: 'already_pending' },
  ])
})

test('un bilan déjà établi cette semaine est renvoyé sans nouvel appel au modèle', async () => {
  await review()
  anthropic.callModel.mockClear()

  const { body } = await review()

  expect(anthropic.callModel).not.toHaveBeenCalled()
  expect(store.saveReview).toHaveBeenCalledTimes(1)
  expect(body.review).toMatchObject({ id: 'bilan-1', weekOf: '2026-12-21' })
  expect(body.proposals).toMatchObject([{ id: 'proposition-1' }])
})

test('une semaine sans aucune donnée n appelle pas le modèle', async () => {
  const empty: WeekStats = {
    ...summary,
    sessions: { done: 0, planned: 0 },
    protein: { daysMet: 0, daysLogged: 0, targetG: 120 },
    weight: { averageKg: null, trendKgPerWeek: null },
  }

  const { status, body } = await review({ signals: [], summary: empty })

  expect(status).toBe(200)
  expect(body).toEqual({ review: null, proposals: [], commentary: [] })
  expect(anthropic.callModel).not.toHaveBeenCalled()
  expect(store.saveReview).not.toHaveBeenCalled()
})

const lowSteps: Signal = {
  kind: 'low_steps',
  detail: { averagePerDay: 7450, daysMeasured: 7, target: 8000 },
}
const stepsSentence = 'Vos pas ont reculé de 9 100 à 7 450 par jour.'

test('sans signal d entraînement, le modèle rédige le commentaire et toute proposition est écartée', async () => {
  anthropic.callModel.mockResolvedValue(modelReply({ commentary: [stepsSentence], proposals: [deload] }))

  const { body } = await review({ signals: [lowSteps], summary })

  const [, request] = anthropic.callModel.mock.calls[0]
  expect(request.system).toContain('ne proposez aucun ajustement')
  expect(body.proposals).toEqual([])
  expect(body.commentary).toEqual([stepsSentence])
  expect(store.insertProposals).not.toHaveBeenCalled()
  expect(store.saveReview.mock.calls[0][0].commentary).toEqual([stepsSentence])
  expect(store.saveReview.mock.calls[0][0].discarded).toEqual([{ proposal: deload, reason: 'no_trigger_signal' }])
})

test('le commentaire est filtré avant d être enregistré', async () => {
  anthropic.callModel.mockResolvedValue(
    modelReply({
      commentary: ['Pensez à bien dormir.', 'Deux nuits sous 6 h cette semaine.'],
      proposals: [],
    }),
  )

  const { body } = await review()

  expect(body.commentary).toEqual(['Deux nuits sous 6 h cette semaine.'])
  expect(store.saveReview.mock.calls[0][0].commentary).toEqual(['Deux nuits sous 6 h cette semaine.'])
  expect(store.saveReview.mock.calls[0][0].discarded).toContainEqual({
    proposal: 'Pensez à bien dormir.',
    reason: 'commentary:no_figure',
  })
})

test('une hausse de charge est écartée quand la récupération est mauvaise', async () => {
  const sleep: Signal = { kind: 'short_sleep', detail: { averageHours: 5.4, nightsMeasured: 6, shortNights: 4 } }
  const raise = { ...deload, change: { loadKg: 42 } }
  anthropic.callModel.mockResolvedValue(modelReply({ commentary: [], proposals: [raise] }))

  const { body } = await review({ signals: [stagnation, sleep], summary })

  const [, request] = anthropic.callModel.mock.calls[0]
  expect(request.system).toContain('aucune hausse de charge ni de volume')
  expect(body.proposals).toEqual([])
  expect(store.saveReview.mock.calls[0][0].discarded).toEqual([{ proposal: raise, reason: 'poor_recovery' }])
})

test('un commentaire de cinq phrases garde les quatre premières et les propositions', async () => {
  const sentences = [1, 2, 3, 4, 5].map((n) => `Séance numéro ${n} validée.`)
  anthropic.callModel.mockResolvedValue(modelReply({ commentary: sentences, proposals: [deload] }))

  const { body } = await review()

  expect(body.commentary).toEqual(sentences.slice(0, 4))
  expect(store.insertProposals).toHaveBeenCalledWith('bilan-1', [deload])
  expect(store.saveReview.mock.calls[0][0].discarded).toEqual([
    { proposal: sentences[4], reason: 'commentary:over_limit' },
  ])
})

test('un bilan déjà établi renvoie son commentaire sans appeler le modèle', async () => {
  anthropic.callModel.mockResolvedValue(modelReply({ commentary: [stepsSentence], proposals: [] }))
  await review()
  anthropic.callModel.mockClear()

  const { body } = await review()

  expect(anthropic.callModel).not.toHaveBeenCalled()
  expect(body.commentary).toEqual([stepsSentence])
})

test('les chiffres de la montre figurent dans le message au modèle', async () => {
  const health = {
    steps: { averagePerDay: 7450, daysMeasured: 7, daysAtTarget: 2, target: 8000 },
    sleep: { averageHours: 6.8, nightsMeasured: 6, shortNights: 1 },
    restingHr: { averageBpm: 61, daysMeasured: 6, baselineBpm: 56 },
    hrv: { averageMs: null, daysMeasured: 0, baselineMs: null },
    vo2max: { last: 41.2, delta8Weeks: 0.6 },
    workouts: [{ kind: 'Marche', count: 3, minutes: 95 }],
    missingDays: 1,
    lastSyncAt: '2026-12-21T05:12:00Z',
  }

  await review({ signals: [stagnation], summary: { ...summary, health } })

  const content = anthropic.callModel.mock.calls[0][1].messages[0].content
  expect(content).toContain('Pas : 7450 par jour en moyenne')
  expect(content).toContain('Fréquence cardiaque au repos : 61 bpm (référence 56)')
  expect(content).toContain('Marche × 3 (95 min)')
  expect(content).toContain('Jours sans données de la montre : 1 sur 7.')
  expect(content).toContain('Variabilité cardiaque : non mesuré')
})

test('un corps invalide répond 400 sans appel au modèle', async () => {
  const { status } = await review({ signals: [{ kind: 'inconnu', detail: {} }], summary })

  expect(status).toBe(400)
  expect(anthropic.callModel).not.toHaveBeenCalled()
})

test('un échec de l appel au modèle répond 502 et n enregistre rien', async () => {
  anthropic.callModel.mockRejectedValue(new Error('réseau'))

  const { status } = await review()

  expect(status).toBe(502)
  expect(store.saveReview).not.toHaveBeenCalled()
  expect(store.insertProposals).not.toHaveBeenCalled()
})

test('si les propositions ne s enregistrent pas, le bilan est annulé pour pouvoir être refait', async () => {
  store.insertProposals.mockRejectedValueOnce(new Error('réseau'))

  const { status } = await review()

  expect(status).toBe(502)
  expect(store.deleteReview).toHaveBeenCalledWith('bilan-1')
  expect(store.reviews).toEqual([])
})

test('une proposition en attente depuis une semaine a expiré et ne bloque plus sa paire', async () => {
  store = memoryStore({
    history: [{ kind: 'load', target: 'presse-cuisses', status: 'pending', proposedOn: '2026-12-10' }],
  })
  stores.supabaseReviewStore.mockImplementation(() => store)

  await review()

  expect(store.insertProposals).toHaveBeenCalledWith('bilan-1', [deload])
})

const watchHealth = (overrides: Record<string, unknown> = {}) => ({
  steps: { averagePerDay: 7450, daysMeasured: 7, daysAtTarget: 2, target: 8000 },
  sleep: { averageHours: 6.8, nightsMeasured: 6, shortNights: 1 },
  restingHr: { averageBpm: 61, daysMeasured: 6, baselineBpm: 56 },
  hrv: { averageMs: null, daysMeasured: 0, baselineMs: null },
  vo2max: { last: 41.2, delta8Weeks: 0.6 },
  workouts: [],
  missingDays: 1,
  lastSyncAt: '2026-12-21T05:12:00Z',
  ...overrides,
})

test('aucun chiffre de santé n apparaît dans les journaux du bilan', async () => {
  const error = vi.spyOn(console, 'error').mockImplementation(() => {})
  anthropic.callModel.mockResolvedValue(
    modelReply({ commentary: ['Au repos 61 bpm, soit 2000 calories de moins.'], proposals: [] }),
  )
  await review({ signals: [stagnation], summary: { ...summary, health: watchHealth() } })

  anthropic.callModel.mockResolvedValue(modelReply({ commentary: [], proposals: [deload] }))
  store = memoryStore()
  stores.supabaseReviewStore.mockImplementation(() => store)
  store.insertProposals.mockRejectedValueOnce(new Error('Failing row contains (… 61 …)'))
  const { status } = await review({ signals: [stagnation], summary: { ...summary, health: watchHealth() } })

  expect(status).toBe(502)
  const printed = JSON.stringify([console.info, console.warn, error].flatMap((spy) => vi.mocked(spy).mock.calls))
  expect(printed).toContain('commentary:calories')
  expect(printed).not.toContain('61')
})

test('une moyenne sur trop peu de jours est signalée incomplète au modèle', async () => {
  const health = watchHealth({ sleep: { averageHours: 5.7, nightsMeasured: 3, shortNights: 3 } })

  await review({ signals: [stagnation], summary: { ...summary, health } })

  const content = anthropic.callModel.mock.calls[0][1].messages[0].content as string
  const lines = content.split('\n')
  expect(lines.find((line) => line.startsWith('- Sommeil'))).toMatch(/\(données incomplètes\)$/)
  expect(lines.find((line) => line.startsWith('- Pas'))).not.toContain('incomplètes')
  expect(lines.find((line) => line.startsWith('- Variabilité'))).not.toContain('incomplètes')
})

test('l écart de forme cardio s écrit avec son signe', async () => {
  await review({ signals: [stagnation], summary: { ...summary, health: watchHealth() } })
  const first = anthropic.callModel.mock.calls[0][1].messages[0].content as string
  expect(first).toContain('(+0,6 sur 8 semaines)')

  anthropic.callModel.mockClear()
  store = memoryStore()
  stores.supabaseReviewStore.mockImplementation(() => store)
  const down = watchHealth({ vo2max: { last: 40, delta8Weeks: -1.2 } })
  await review({ signals: [stagnation], summary: { ...summary, health: down } })
  expect(anthropic.callModel.mock.calls[0][1].messages[0].content).toContain('(−1,2 sur 8 semaines)')
})

test('un résumé envoyé sans health reste accepté', async () => {
  const { health: _health, ...legacy } = summary

  const { status } = await review({ signals: [stagnation], summary: legacy })

  expect(status).toBe(200)
})

// Programme maison (lot 2, 17/12/2026) : un seul haltère réglable et le poids du corps.
const homeGuard = () =>
  guard({
    program: [
      {
        slug: 'squat-goblet',
        name: 'Goblet squat',
        muscleGroup: 'Quadriceps',
        equipment: 'Haltère',
        tracksLoad: true,
        unit: 'reps',
        targetSets: 4,
        targetReps: 12,
        lastLoadKg: 8,
      },
    ],
    catalogue: [
      { slug: 'squat-goblet', name: 'Goblet squat', muscleGroup: 'Quadriceps', equipment: 'Haltère', alternativeSlugs: ['presse-cuisses', 'squat-bulgare'] },
      { slug: 'presse-cuisses', name: 'Presse à cuisses', muscleGroup: 'Quadriceps', equipment: 'Machine', alternativeSlugs: [] },
      { slug: 'squat-bulgare', name: 'Squat bulgare', muscleGroup: 'Quadriceps', equipment: 'Haltère', alternativeSlugs: [] },
    ],
    dumbbellLoads: [2, 4, 6, 8, 10, 12],
    availableEquipment: ['Haltère', 'Poids du corps'],
  })

test('le bilan sait que Brayan s’entraîne à la maison, et ne parle plus de salle', async () => {
  await review()

  const [, request] = anthropic.callModel.mock.calls[0]
  expect(request.system).toContain('à la maison')
  expect(request.system).not.toContain('en salle')
  expect(request.system).toContain('au plus un palier au-dessus ou au-dessous de la dernière')
})

test('le matériel, les charges de l’haltère et le matériel de chaque exercice sont donnés au modèle', async () => {
  store = memoryStore({ guard: homeGuard() })
  stores.supabaseReviewStore.mockImplementation(() => store)

  await review()

  const content = anthropic.callModel.mock.calls[0][1].messages[0].content as string
  expect(content).toContain('- Matériel : Haltère, Poids du corps ; charges de l’haltère : 2 à 12 kg (2, 4, 6, 8, 10, 12).')
  expect(content).toContain('- squat-goblet : Goblet squat (Haltère), 4 × 12, dernière charge 8 kg')
  // Hors période débutant : seuls les remplaçants faisables avec son matériel sont listés.
  expect(content.split('\n')).toContain('- squat-goblet → squat-bulgare')
})

test('une charge de l’haltère deux paliers plus haut est écartée par le code', async () => {
  const stagnating: Signal = {
    kind: 'stagnation',
    detail: { slug: 'squat-goblet', exercise: 'Goblet squat', loadKg: 8, sessions: 3, since: '2026-11-30' },
  }
  const jump: Proposal = { kind: 'load', target: 'squat-goblet', change: { loadKg: 12 }, rationale: 'Trois séances à 8 kg.' }
  const step: Proposal = { kind: 'load', target: 'squat-goblet', change: { loadKg: 6 }, rationale: 'Trois séances à 8 kg.' }
  anthropic.callModel.mockResolvedValue(modelReply({ commentary: [], proposals: [jump] }))
  store = memoryStore({ guard: homeGuard() })
  stores.supabaseReviewStore.mockImplementation(() => store)

  await review({ signals: [stagnating], summary })

  expect(store.saveReview.mock.calls[0][0].discarded).toEqual([{ proposal: jump, reason: 'load_not_on_dumbbell_step' }])

  anthropic.callModel.mockResolvedValue(modelReply({ commentary: [], proposals: [step] }))
  store = memoryStore({ guard: homeGuard() })
  stores.supabaseReviewStore.mockImplementation(() => store)

  const { body } = await review({ signals: [stagnating], summary })

  expect(body.proposals).toMatchObject([{ kind: 'load', target: 'squat-goblet', change: { loadKg: 6 } }])
})

test('haltère au maximum : le signal déclenche le bilan, décrit au modèle, et une hausse de volume passe', async () => {
  const atMax: Signal = {
    kind: 'dumbbell_max',
    detail: { slug: 'squat-goblet', exercise: 'Goblet squat', loadKg: 12, validatedSessions: 2, totalReps: 50 },
  }
  const more: Proposal = {
    kind: 'volume',
    target: 'squat-goblet',
    change: { sets: 4, reps: 17 },
    rationale: 'Deux séances validées à 12 kg, la charge la plus lourde.',
  }
  anthropic.callModel.mockResolvedValue(modelReply({ commentary: [], proposals: [more] }))
  store = memoryStore({ guard: homeGuard() })
  stores.supabaseReviewStore.mockImplementation(() => store)

  const { status, body } = await review({ signals: [atMax], summary })

  expect(status).toBe(200)
  const [, request] = anthropic.callModel.mock.calls[0]
  expect(request.messages[0].content).toContain(
    'Haltère au maximum : Goblet squat (squat-goblet), 2 séances validées à 12 kg, la charge la plus lourde de l’haltère, dont la dernière (50 répétitions au total à la dernière).',
  )
  expect(request.system).toContain('Haltère au maximum (signal « Haltère au maximum »)')
  expect(request.system).not.toContain('ne proposez aucun ajustement')
  expect(body.proposals).toMatchObject([{ kind: 'volume', target: 'squat-goblet', change: { sets: 4, reps: 17 } }])
})

test('une stagnation au maximum déjà validé de l’haltère est dite au modèle ; ni charge ni volume n’y passent', async () => {
  const tempo: Signal = {
    kind: 'stagnation',
    detail: { slug: 'squat-goblet', exercise: 'Goblet squat', loadKg: 12, sessions: 3, since: '2026-11-30', atDumbbellMax: true },
  }
  const lower: Proposal = { kind: 'load', target: 'squat-goblet', change: { loadKg: 10 }, rationale: 'Trois séances à 12 kg.' }
  const oneMoreSet: Proposal = {
    kind: 'volume',
    target: 'squat-goblet',
    change: { sets: 5, reps: 12 },
    rationale: 'Trois séances à 12 kg.',
  }
  anthropic.callModel.mockResolvedValue(modelReply({ commentary: [], proposals: [lower, oneMoreSet] }))
  store = memoryStore({ guard: homeGuard() })
  stores.supabaseReviewStore.mockImplementation(() => store)

  const { body } = await review({ signals: [tempo], summary })

  const [, request] = anthropic.callModel.mock.calls[0]
  expect(request.messages[0].content).toContain('C’est la charge la plus lourde de l’haltère, déjà validée : la descente lente est en cours.')
  expect(request.system).toContain('ne proposez ni charge plus basse')
  expect(request.system).toContain('Rien sur cet exercice')
  // Le code l’assure aussi : une série de plus, à chaque bilan, alourdirait une cible déjà manquée.
  expect(body.proposals).toEqual([])
  expect(store.saveReview.mock.calls[0][0].discarded).toEqual([
    { proposal: lower, reason: 'tempo_plateau' },
    { proposal: oneMoreSet, reason: 'tempo_plateau' },
  ])

  // Sans la mention, la même stagnation garde la règle commune : un palier plus bas passe.
  const plain: Signal = { ...tempo, detail: { ...tempo.detail, atDumbbellMax: undefined } }
  anthropic.callModel.mockResolvedValue(modelReply({ commentary: [], proposals: [lower] }))
  store = memoryStore({ guard: homeGuard() })
  stores.supabaseReviewStore.mockImplementation(() => store)
  const { body: common } = await review({ signals: [plain], summary })
  expect(common.proposals).toMatchObject([{ kind: 'load', target: 'squat-goblet', change: { loadKg: 10 } }])
})

test('le modèle voit la fourchette et la consigne de chaque ligne, et un exercice de deux jours une seule fois', async () => {
  const base = homeGuard()
  const rowing = {
    ...base.program[0],
    slug: 'rowing-un-bras',
    name: 'Rowing un bras',
    muscleGroup: 'Dos',
    targetSets: 3,
    targetReps: 20,
    targetRepsMin: 12,
    note: 'Par bras, 1 s de pause en haut',
  }
  store = memoryStore({ guard: { ...base, program: [...base.program, rowing, rowing] } })
  stores.supabaseReviewStore.mockImplementation(() => store)

  await review()

  const content = anthropic.callModel.mock.calls[0][1].messages[0].content as string
  const line = '- rowing-un-bras : Rowing un bras (Haltère), 3 × 12-20 (Par bras, 1 s de pause en haut), dernière charge 8 kg'
  expect(content.split('\n').filter((row) => row === line)).toHaveLength(1)
})
