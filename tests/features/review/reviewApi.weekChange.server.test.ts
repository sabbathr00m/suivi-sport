// @vitest-environment node
import { afterAll, afterEach, beforeAll, beforeEach, expect, test, vi } from 'vitest'
import type { GuardContext } from '../../../api/_lib/guards'
import type { NewReview, ReviewRecord, StoredProposal } from '../../../api/_lib/reviewStore'
import type { Proposal } from '../../../api/_lib/schemas'
import type { Signal } from '../../../src/lib/domain/signals'
import { parisDay } from '../../../src/lib/domain/week'
import type { WeekStats } from '../../../src/lib/domain/weeklyReview'
import { fakeSupabaseAuth } from '../../api/fakeSupabaseAuth'

// Changement de semaine pendant une analyse (relecture du 05/12, suite de F2) : le vrai requestReview
// de l'app, branché par fetch sur le vrai POST /api/review, avec une base en mémoire qui se comporte
// comme la vraie (propositions lues au chargement du contexte, un bilan par semaine, proposed_on au
// jour de Paris de l'insertion). Dimanche à 23 h 59 min 50 s, l'analyse de la semaine du 14 est en
// route ; lundi à 0 h 0 min 35 s, l'app reprise demande celle de la semaine du 21. Seul le modèle est
// simulé, et chaque réponse attend qu'on la libère (il met des dizaines de secondes).

const anthropic = vi.hoisted(() => ({ callModel: vi.fn() }))
vi.mock('../../../api/_lib/anthropic', () => anthropic)
const stores = vi.hoisted(() => ({ current: null as unknown }))
vi.mock('../../../api/_lib/reviewStore', () => ({ supabaseReviewStore: () => stores.current }))
const session = vi.hoisted(() => ({ token: '' }))
vi.mock('../../../src/lib/supabase', () => ({
  supabase: { auth: { getSession: async () => ({ data: { session: { access_token: session.token } } }) } },
}))

import { POST } from '../../../api/review'
import { requestReview } from '../../../src/features/review/reviewApi'

const stagnation: Signal = {
  kind: 'stagnation',
  detail: { slug: 'presse-cuisses', exercise: 'Presse à cuisses', loadKg: 40, sessions: 3, since: '2026-11-30' },
}

const summary = (from: string, to: string): WeekStats => ({
  from,
  to,
  sessions: { done: 3, planned: 4 },
  protein: { daysMet: 4, daysLogged: 6, targetG: 120 },
  weight: { averageKg: 90.2, trendKgPerWeek: -0.3 },
  waist: { lastCm: 95, deltaCm4Weeks: -1 },
  health: null,
})

const guard = (today: string): GuardContext => ({
  today,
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
    { slug: 'presse-cuisses', name: 'Presse à cuisses', muscleGroup: 'Quadriceps', equipment: 'Machine', alternativeSlugs: [] },
  ],
  dumbbellLoads: [],
  availableEquipment: null,
})

const deload: Proposal = {
  kind: 'load',
  target: 'presse-cuisses',
  change: { loadKg: 36 },
  rationale: 'Trois séances à 40 kg sans valider : redescendre à 36 kg pour reconstruire.',
}

function realisticStore() {
  const reviews: ReviewRecord[] = []
  const proposals: StoredProposal[] = []
  return {
    reviews,
    proposals,
    findReview: async (weekOf: string) => reviews.find((review) => review.weekOf === weekOf) ?? null,
    proposalsOf: async (reviewId: string) => proposals.filter((proposal) => proposal.reviewId === reviewId),
    // Comme la vraie base : les propositions sont lues au chargement du contexte.
    loadContext: async (today: string) => ({
      guard: guard(today),
      history: proposals.map(({ kind, target, status, proposedOn }) => ({ kind, target, status, proposedOn })),
    }),
    // Comme l'unicité (user_id, week_of) : un second bilan de la même semaine est refusé.
    saveReview: async (review: NewReview) => {
      if (reviews.some((known) => known.weekOf === review.weekOf)) return null
      const record = { id: `bilan-${reviews.length + 1}`, weekOf: review.weekOf, createdAt: new Date().toISOString(), commentary: review.commentary }
      reviews.push(record)
      return record
    },
    deleteReview: async (reviewId: string) => {
      const index = reviews.findIndex((review) => review.id === reviewId)
      if (index >= 0) reviews.splice(index, 1)
    },
    insertProposals: async (reviewId: string, accepted: Proposal[]) => {
      const proposedOn = parisDay(new Date())
      const rows = accepted.map((proposal, i) => ({
        ...proposal,
        id: `proposition-${proposals.length + i + 1}`,
        status: 'pending' as const,
        reviewId,
        proposedOn,
      }))
      proposals.push(...rows)
      return rows
    },
  }
}

const gates: Array<() => void> = []
let store: ReturnType<typeof realisticStore>
let jwks: typeof fetch

// Une seule paire de clés pour tout le fichier : le serveur garde en cache les clés du projet.
beforeAll(async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-20T22:00:00Z'))
  const auth = await fakeSupabaseAuth()
  session.token = await auth.sign({ expiresAt: Math.floor(Date.parse('2026-12-23T00:00:00Z') / 1000) })
  jwks = globalThis.fetch
})

afterAll(() => {
  vi.useRealTimers()
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

beforeEach(async () => {
  vi.setSystemTime(new Date('2026-12-20T22:59:50Z')) // dimanche 23 h 59 min 50 s à Paris
  vi.spyOn(console, 'info').mockImplementation(() => {})
  gates.length = 0
  store = realisticStore()
  stores.current = store
  anthropic.callModel.mockReset()
  anthropic.callModel.mockImplementation(
    () =>
      new Promise((resolve) => {
        gates.push(() =>
          resolve({
            text: '',
            json: { commentary: ['Une séance sur quatre.'], proposals: [deload] },
            stopReason: 'end_turn',
            usage: { inputTokens: 1, outputTokens: 1 },
            model: 'deep',
          }),
        )
      }),
  )
  vi.stubGlobal('fetch', (input: string | URL | Request, init?: RequestInit) =>
    input === '/api/review' ? POST(new Request('http://localhost/api/review', init)) : jwks(input, init),
  )
})

afterEach(() => {
  vi.stubGlobal('fetch', jwks)
  vi.restoreAllMocks()
})

const pendingDeloads = () =>
  store.proposals.filter((proposal) => proposal.status === 'pending' && proposal.kind === 'load' && proposal.target === 'presse-cuisses')

test('lundi à 0 h, la demande de la nouvelle semaine pendant l’analyse de dimanche n’enregistre pas deux fois la même proposition', async () => {
  const sunday = requestReview({ signals: [stagnation], summary: summary('2026-12-07', '2026-12-13') })
  await vi.waitFor(() => expect(anthropic.callModel).toHaveBeenCalledTimes(1))

  vi.setSystemTime(new Date('2026-12-20T23:00:35Z')) // lundi 0 h 0 min 35 s à Paris
  const monday = requestReview({ signals: [stagnation], summary: summary('2026-12-14', '2026-12-20') })
  await new Promise((resolve) => setTimeout(resolve, 150))

  // Le modèle répond à chaque analyse, quand on la lui demande.
  let settled = false
  const done = Promise.allSettled([sunday, monday]).then(() => {
    settled = true
  })
  for (let released = 0, rounds = 0; !settled && rounds < 200; rounds++) {
    while (released < gates.length) gates[released++]()
    await new Promise((resolve) => setTimeout(resolve, 10))
  }
  await done

  await expect(sunday).resolves.toMatchObject({ from: '2026-12-07' })
  await expect(monday).resolves.toMatchObject({ from: '2026-12-14' })
  expect(store.reviews.map((review) => review.weekOf)).toEqual(['2026-12-14', '2026-12-21'])
  expect(pendingDeloads()).toHaveLength(1)
})

test('témoin : l’analyse de dimanche finie avant la demande de lundi, le serveur écarte le doublon', async () => {
  const sunday = requestReview({ signals: [stagnation], summary: summary('2026-12-07', '2026-12-13') })
  await vi.waitFor(() => expect(anthropic.callModel).toHaveBeenCalledTimes(1))
  gates[0]()
  await sunday

  vi.setSystemTime(new Date('2026-12-21T07:00:00Z')) // lundi 8 h à Paris
  const monday = requestReview({ signals: [stagnation], summary: summary('2026-12-14', '2026-12-20') })
  await vi.waitFor(() => expect(anthropic.callModel).toHaveBeenCalledTimes(2))
  gates[1]()
  await monday

  expect(store.reviews.map((review) => review.weekOf)).toEqual(['2026-12-14', '2026-12-21'])
  expect(pendingDeloads()).toHaveLength(1)
})
