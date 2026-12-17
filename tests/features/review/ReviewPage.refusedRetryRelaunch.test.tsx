import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterAll, afterEach, beforeAll, beforeEach, expect, test, vi } from 'vitest'
import type { GuardContext } from '../../../api/_lib/guards'
import type { ReviewRecord, ReviewStore } from '../../../api/_lib/reviewStore'
import type { ReviewData, WeekStats } from '../../../src/lib/domain/weeklyReview'
import { fakeSupabaseAuth } from '../../api/fakeSupabaseAuth'

// La relance faite de l'écran resté au dimanche après minuit part, et le serveur la refuse (409) ;
// mais iOS ferme la web app avant que la réponse n'arrive (passage à une autre app gourmande). Seule
// reste la trace de l'envoi sur l'appareil (« suivi-sport:bilans-en-cours ») : rouverte lundi sur le
// Bilan, l'app ne doit pas attendre cinq minutes un bilan que le serveur n'enregistrera jamais. Le vrai
// onglet Bilan, le vrai requestReview et le vrai POST /api/review, sur une base en mémoire ; seuls le
// modèle, les données de la semaine, le réseau et le temps sont simulés. La relance de l'app est
// simulée par un nouveau chargement des modules de l'app (vi.resetModules).

const anthropic = vi.hoisted(() => ({ callModel: vi.fn() }))
vi.mock('../../../api/_lib/anthropic', () => anthropic)

const db = vi.hoisted(() => ({ reviews: [] as Array<ReviewRecord & { period: string }> }))
const session = vi.hoisted(() => ({ token: '' }))

vi.mock('../../../src/lib/supabase', () => ({
  supabase: {
    auth: { getSession: async () => ({ data: { session: { access_token: session.token } } }) },
    from: (table: string) => ({
      select: () => ({
        eq: (_column: string, weekOf: string) => ({
          maybeSingle: async () => {
            const found = table === 'weekly_reviews' ? db.reviews.find((review) => review.weekOf === weekOf) : undefined
            return { data: found ? { commentary: found.commentary } : null, error: null }
          },
        }),
        order: async () => ({ data: [], error: null }),
      }),
    }),
  },
}))

const presseAt40 = ['2026-11-30', '2026-12-07', '2026-12-14'].map((day) => ({ day, load: 40, allRepsCompleted: false }))
// Trois séances à 40 kg sans valider : une stagnation, de quoi demander un bilan.
const stagnating = (today: string): ReviewData => ({
  today,
  programWeekdays: [1, 2, 3, 4],
  proteinTargetG: 120,
  sessions: presseAt40.map(({ day }) => ({ day, programDayId: 'd1', status: 'partial' as const })),
  exercises: [{ slug: 'presse-cuisses', name: 'Presse à cuisses', entries: presseAt40 }],
  nutrition: [],
  weighIns: [],
  waists: [],
})

vi.mock('../../../src/features/review/reviewApi', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/features/review/reviewApi')>()),
  fetchReviewData: async (today: string) => ({ data: stagnating(today), names: { 'presse-cuisses': 'Presse à cuisses' } }),
}))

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

const store: ReviewStore = {
  findReview: async (weekOf) => db.reviews.find((review) => review.weekOf === weekOf) ?? null,
  proposalsOf: async () => [],
  loadContext: async (today) => ({ guard: guard(today), history: [] }),
  saveReview: async (review) => {
    if (db.reviews.some((known) => known.weekOf === review.weekOf)) return null
    const record = {
      id: `bilan-${db.reviews.length + 1}`,
      weekOf: review.weekOf,
      createdAt: new Date().toISOString(),
      commentary: review.commentary,
      period: (review.summary as WeekStats).from,
    }
    db.reviews.push(record)
    return record
  },
  deleteReview: async (reviewId) => {
    db.reviews = db.reviews.filter((review) => review.id !== reviewId)
  },
  insertProposals: async () => [],
}
vi.mock('../../../api/_lib/reviewStore', () => ({ supabaseReviewStore: () => store }))

import { POST } from '../../../api/review'
import { ReviewPage } from '../../../src/features/review/ReviewPage'

// Chaque envoi : heure de départ, période, et statut de la réponse du serveur.
const posts: Array<{ at: string; from: string; status?: number }> = []
// La web app est fermée avant que la réponse du prochain envoi n'arrive : elle ne lui parvient jamais.
let closedBeforeNextReply = false
let jwks: typeof fetch

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'], shouldAdvanceTime: true })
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

beforeEach(() => {
  vi.spyOn(console, 'info').mockImplementation(() => {})
  vi.spyOn(console, 'error').mockImplementation(() => {})
  db.reviews = []
  posts.length = 0
  closedBeforeNextReply = false
  localStorage.clear()
  anthropic.callModel.mockReset()
  anthropic.callModel.mockImplementation(async (_route: string, request: { messages: Array<{ content: string }> }) => ({
    text: '',
    json: { commentary: [request.messages[0].content.split('\n')[0]], proposals: [] },
    stopReason: 'end_turn',
    usage: { inputTokens: 1, outputTokens: 1 },
    model: 'deep',
  }))
  vi.stubGlobal('fetch', async (input: string | URL | Request, init?: RequestInit) => {
    if (input !== '/api/review') return jwks(input, init)
    const { summary } = JSON.parse(String(init?.body)) as { summary: WeekStats }
    const sent: { at: string; from: string; status?: number } = { at: new Date().toISOString(), from: summary.from }
    posts.push(sent)
    const response = await POST(new Request('http://localhost/api/review', init))
    sent.status = response.status
    if (closedBeforeNextReply) {
      closedBeforeNextReply = false
      return new Promise<Response>(() => {})
    }
    return response
  })
})

afterEach(async () => {
  for (let turn = 0; turn < 3; turn++) await elapse(305_000)
  vi.stubGlobal('fetch', jwks)
  vi.restoreAllMocks()
})

const elapse = (ms: number) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms)
  })

async function answered(count: number) {
  await vi.waitFor(() => expect(posts.filter((post) => post.status !== undefined)).toHaveLength(count), { timeout: 3_000 })
  for (let turn = 0; turn < 3; turn++) await elapse(500)
}

/**
 * iOS a fermé la web app ; rouverte, elle recharge ses modules : la demande en cours n'est plus en
 * mémoire, seule sa trace sur l'appareil (« suivi-sport:bilans-en-cours ») reste.
 */
async function relaunchedReviewPage() {
  vi.resetModules()
  vi.doMock('../../../src/features/review/reviewApi', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../../src/features/review/reviewApi')>()),
    fetchReviewData: async (today: string) => ({ data: stagnating(today), names: { 'presse-cuisses': 'Presse à cuisses' } }),
  }))
  return (await import('../../../src/features/review/ReviewPage')).ReviewPage
}

test('« Relancer l’analyse » touché lundi à 0 h 1 sur l’écran resté au dimanche, iOS ferme la web app avant la réponse ; rouverte à 0 h 2 sur le Bilan, la demande de la nouvelle semaine part sans attendre cinq minutes', async () => {
  // Dimanche 23 h 59 : l'analyse échoue (modèle surchargé), l'échec revient aussitôt avec la relance.
  anthropic.callModel.mockRejectedValueOnce(new Error('overloaded_error'))
  const sunday = new Date('2026-12-20T22:59:00Z')
  vi.setSystemTime(sunday)
  const first = render(<ReviewPage date={sunday} active onOpenProfile={() => {}} onDiscuss={() => {}} />)
  await screen.findByText('L’analyse de la semaine n’a pas abouti.', undefined, { timeout: 3_000 })

  // Lundi 0 h 1 : la relance part avec la période du 7 au 13, le serveur la refuse (409) ; Brayan passe
  // aussitôt à une autre app, et iOS ferme la web app avant que la réponse n'arrive.
  vi.setSystemTime(new Date('2026-12-20T23:01:00Z'))
  closedBeforeNextReply = true
  fireEvent.click(screen.getByRole('button', { name: 'Relancer l’analyse' }))
  await answered(2)
  expect(posts.map(({ from, status }) => [from, status])).toEqual([
    ['2026-12-07', 502],
    ['2026-12-07', 409],
  ])
  first.unmount()

  // Lundi 0 h 2 : rouverte, la web app repart de zéro sur l'onglet Bilan, à la date du jour.
  const monday = new Date('2026-12-20T23:02:00Z')
  vi.setSystemTime(monday)
  const Relaunched = await relaunchedReviewPage()
  render(<Relaunched date={monday} active onOpenProfile={() => {}} onDiscuss={() => {}} />)
  for (let second = 0; second < 30; second++) await elapse(1_000)

  // Le serveur n'enregistrera jamais rien pour la période passée : rien à attendre.
  expect(posts.map(({ from }) => from)).toContain('2026-12-14')
  expect(await screen.findByText('Période : du 14 décembre 2026 au 20 décembre 2026.')).toBeInTheDocument()
})
