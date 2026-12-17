import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterAll, afterEach, beforeAll, beforeEach, expect, test, vi } from 'vitest'
import type { GuardContext } from '../../../api/_lib/guards'
import type { ReviewRecord, ReviewStore, StoredProposal } from '../../../api/_lib/reviewStore'
import { parisDay } from '../../../src/lib/domain/week'
import type { ReviewData, WeekStats } from '../../../src/lib/domain/weeklyReview'
import { fakeSupabaseAuth } from '../../api/fakeSupabaseAuth'

// Dimanche minuit, quand l'horloge de l'iPhone et celle du serveur ne marquent pas tout à fait la même
// heure. Le serveur refuse (409) la période qui n'est pas celle de sa propre date, et rend la sienne.
// Le vrai onglet Bilan, le vrai requestReview et le vrai POST /api/review, sur une base en mémoire ;
// seuls le modèle, les données de la semaine et le temps sont simulés. L'avance de l'horloge du
// serveur sur celle du téléphone est simulée en décalant l'heure pendant que la fonction du serveur
// traite la demande.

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
        order: async () => ({
          data: (table === 'proposals' ? db.proposals : []).map((proposal) => ({
            id: proposal.id,
            type: proposal.kind,
            content: { target: proposal.target, change: proposal.change },
            reasoning: proposal.rationale,
            status: proposal.status,
            proposed_on: proposal.proposedOn,
          })),
          error: null,
        }),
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
  proposalsOf: async (reviewId) => db.proposals.filter((proposal) => proposal.reviewId === reviewId),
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

const WEEK_PASSED =
  'Le bilan de cette semaine ne peut plus être établi. Quittez l’app, puis revenez-y pour voir celui de la semaine suivante.'

// Avance de l'horloge du serveur sur celle du téléphone (négative : le serveur retarde).
let serverAheadMs = 0
// Chaque réponse du serveur : heure du téléphone à l'envoi, période envoyée, statut.
const replies: Array<{ at: string; from: string; status: number }> = []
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
  replies.length = 0
  serverAheadMs = 0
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
    const at = new Date().toISOString()
    // La fonction du serveur lit l'heure de sa propre horloge.
    const shift = serverAheadMs
    vi.setSystemTime(Date.now() + shift)
    try {
      const response = await POST(new Request('http://localhost/api/review', init))
      replies.push({ at, from: summary.from, status: response.status })
      return response
    } finally {
      vi.setSystemTime(Date.now() - shift)
    }
  })
})

afterEach(async () => {
  await elapse(10_000)
  vi.stubGlobal('fetch', jwks)
  vi.restoreAllMocks()
})

const elapse = (ms: number) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms)
  })

async function settled() {
  for (let turn = 0; turn < 3; turn++) await elapse(500)
}

/** Le serveur a répondu `count` fois, et l'écran a lu la dernière réponse. */
async function answered(count: number) {
  await vi.waitFor(() => expect(replies).toHaveLength(count), { timeout: 3_000 })
  await settled()
}

test('horloge de l’iPhone en retard de 30 s, demande partie à 23 h 59 min 40 s : l’écran resté au dimanche ne propose pas « Relancer l’analyse », que le serveur, déjà lundi, refuserait', async () => {
  serverAheadMs = 30_000
  const sunday = new Date('2026-12-20T22:59:40Z')
  vi.setSystemTime(sunday)
  render(<ReviewPage date={sunday} active onOpenProfile={() => {}} onDiscuss={() => {}} />)
  await screen.findByText('Analyse de la semaine en cours…')
  await answered(1)

  // Toute demande de cet écran, resté au dimanche, sera refusée : il n'y a rien à relancer.
  expect(screen.queryByRole('button', { name: 'Relancer l’analyse' })).not.toBeInTheDocument()
})

test('témoin : horloge de l’iPhone en avance de 30 s, à lundi 0 h 0 min 10 s, le serveur, encore dimanche, refuse la période du 14 au 20 ; l’échec se dit avec « Relancer l’analyse », qui aboutit une fois minuit passé au serveur', async () => {
  serverAheadMs = -30_000
  const monday = new Date('2026-12-20T23:00:10Z')
  vi.setSystemTime(monday)
  render(<ReviewPage date={monday} active onOpenProfile={() => {}} onDiscuss={() => {}} />)
  await screen.findByText('Analyse de la semaine en cours…')
  await answered(1)
  expect(replies.map(({ from, status }) => [from, status])).toEqual([['2026-12-14', 409]])
  expect(screen.getByRole('alert')).toHaveTextContent('L’analyse de la semaine n’a pas abouti.')

  vi.setSystemTime(new Date('2026-12-20T23:00:45Z'))
  fireEvent.click(screen.getByRole('button', { name: 'Relancer l’analyse' }))
  await answered(2)
  expect(replies.map(({ from, status }) => [from, status])).toEqual([
    ['2026-12-14', 409],
    ['2026-12-14', 200],
  ])
  expect(screen.getByText('Période : du 14 décembre 2026 au 20 décembre 2026.')).toBeInTheDocument()
  expect(db.reviews.map(({ weekOf, period }) => [weekOf, period])).toEqual([['2026-12-21', '2026-12-14']])
})

test('témoin : envoyée à 23 h 59 min 59 s, traitée à 0 h 0 min 1 s, la demande est refusée ; l’écran dit que la semaine est passée, sans relance, et rien n’est enregistré', async () => {
  const sunday = new Date('2026-12-20T22:59:59Z')
  vi.setSystemTime(sunday)
  // Le réseau met deux secondes à porter la demande.
  vi.stubGlobal('fetch', async (input: string | URL | Request, init?: RequestInit) => {
    if (input !== '/api/review') return jwks(input, init)
    const { summary } = JSON.parse(String(init?.body)) as { summary: WeekStats }
    const at = new Date().toISOString()
    await new Promise((resolve) => setTimeout(resolve, 2_000))
    const response = await POST(new Request('http://localhost/api/review', init))
    replies.push({ at, from: summary.from, status: response.status })
    return response
  })
  render(<ReviewPage date={sunday} active onOpenProfile={() => {}} onDiscuss={() => {}} />)
  await screen.findByText('Analyse de la semaine en cours…')
  await elapse(3_000)
  await answered(1)

  expect(parisDay(new Date())).toBe('2026-12-21')
  expect(replies.map(({ from, status }) => [from, status])).toEqual([['2026-12-07', 409]])
  expect(screen.getByRole('alert')).toHaveTextContent(WEEK_PASSED)
  expect(screen.queryByRole('button', { name: 'Relancer l’analyse' })).not.toBeInTheDocument()
  expect(db.reviews).toEqual([])
  expect(anthropic.callModel).not.toHaveBeenCalled()
})
