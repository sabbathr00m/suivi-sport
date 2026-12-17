import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterAll, afterEach, beforeAll, beforeEach, expect, test, vi } from 'vitest'
import type { GuardContext } from '../../../api/_lib/guards'
import type { ReviewRecord, ReviewStore, StoredProposal } from '../../../api/_lib/reviewStore'
import type { ReviewData, WeekStats } from '../../../src/lib/domain/weeklyReview'
import { fakeSupabaseAuth } from '../../api/fakeSupabaseAuth'

// Une demande du Bilan de dimanche dont l'issue n'arrive à l'écran qu'après minuit, l'écran restant au
// dimanche (la coquille ne change de date qu'au retour dans l'app, App.tsx). Le serveur refuse
// désormais toute demande de la semaine passée : une relance faite d'ici ne peut plus aboutir. Le vrai
// onglet Bilan, le vrai requestReview et le vrai POST /api/review, sur une base en mémoire ; seuls le
// modèle, les données de la semaine, le réseau et le temps sont simulés.

const anthropic = vi.hoisted(() => ({ callModel: vi.fn() }))
vi.mock('../../../api/_lib/anthropic', () => anthropic)

const db = vi.hoisted(() => ({
  reviews: [] as Array<ReviewRecord & { period: string }>,
  proposals: [] as StoredProposal[],
}))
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
// La réponse du prochain envoi se perd (réseau coupé), après que le serveur a répondu.
let loseNextReply = false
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
  db.proposals = []
  posts.length = 0
  loseNextReply = false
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
    if (loseNextReply) {
      loseNextReply = false
      throw new TypeError('Load failed')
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

test('dimanche 23 h 57, l’analyse échoue à 0 h 0 min 20 s (délai du modèle dépassé, 200 s) : l’écran resté au dimanche ne propose pas « Relancer l’analyse », que le serveur refuserait', async () => {
  // Le modèle ne répond pas : la fonction abandonne au bout de 200 s, après minuit.
  anthropic.callModel.mockImplementationOnce(
    () => new Promise((_resolve, reject) => setTimeout(() => reject(new Error('Request timed out.')), 200_000)),
  )
  const sunday = new Date('2026-12-20T22:56:40Z')
  vi.setSystemTime(sunday)
  render(<ReviewPage date={sunday} active onOpenProfile={() => {}} onDiscuss={() => {}} />)
  await screen.findByText('Analyse de la semaine en cours…')
  await vi.waitFor(() => expect(anthropic.callModel).toHaveBeenCalledTimes(1), { timeout: 3_000 })
  await elapse(200_000)
  await answered(1)

  expect(posts.map(({ from, status }) => [from, status])).toEqual([['2026-12-07', 502]])
  expect(new Date().toISOString() > '2026-12-20T23:00:00Z').toBe(true)
  // Toute demande de cet écran sera refusée : il n'y a rien à relancer.
  expect(screen.queryByRole('button', { name: 'Relancer l’analyse' })).not.toBeInTheDocument()
})

test('« Relancer l’analyse » touché lundi à 0 h 1 sur l’écran resté au dimanche, la réponse se perd en route ; de retour dans l’app à 0 h 2, la demande de la nouvelle semaine part sans attendre cinq minutes', async () => {
  // Dimanche 23 h 59 : l'analyse échoue (modèle surchargé), l'échec revient aussitôt avec la relance.
  // Le modèle reste surchargé un appel de plus : rien n'est enregistré, que le serveur refuse la
  // période passée ou qu'il l'analyse.
  anthropic.callModel.mockRejectedValueOnce(new Error('overloaded_error'))
  anthropic.callModel.mockRejectedValueOnce(new Error('overloaded_error'))
  const sunday = new Date('2026-12-20T22:59:00Z')
  vi.setSystemTime(sunday)
  const view = render(<ReviewPage date={sunday} active onOpenProfile={() => {}} onDiscuss={() => {}} />)
  await screen.findByText('L’analyse de la semaine n’a pas abouti.', undefined, { timeout: 3_000 })

  // Lundi 0 h 1 : relance avec la période du 7 au 13. Si elle part, le serveur la refuse (409), mais
  // la réponse se perd (iPhone verrouillé juste après le geste, ou réseau coupé).
  vi.setSystemTime(new Date('2026-12-20T23:01:00Z'))
  loseNextReply = true
  fireEvent.click(screen.getByRole('button', { name: 'Relancer l’analyse' }))
  for (let turn = 0; turn < 3; turn++) await elapse(500)
  if (posts.length === 2) await answered(2)
  // Aucune autre réponse ne se perd.
  loseNextReply = false

  // Lundi 0 h 2 : de retour dans l'app, la coquille passe au lundi (App.tsx, visibilitychange).
  const monday = new Date('2026-12-20T23:02:00Z')
  vi.setSystemTime(monday)
  view.rerender(<ReviewPage date={monday} active onOpenProfile={() => {}} onDiscuss={() => {}} />)
  for (let second = 0; second < 30; second++) await elapse(1_000)

  // Le serveur n'enregistrera jamais rien pour la période passée : rien à attendre.
  expect(db.reviews.map(({ period }) => period)).not.toContain('2026-12-07')
  expect(posts.map(({ from }) => from)).toContain('2026-12-14')
})
