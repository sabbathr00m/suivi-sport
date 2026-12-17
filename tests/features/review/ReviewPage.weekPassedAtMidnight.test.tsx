import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterAll, afterEach, beforeAll, beforeEach, expect, test, vi } from 'vitest'
import type { GuardContext } from '../../../api/_lib/guards'
import type { ReviewRecord, ReviewStore, StoredProposal } from '../../../api/_lib/reviewStore'
import { addDays, parisDay } from '../../../src/lib/domain/week'
import { reviewPeriod, type ReviewData, type WeekStats } from '../../../src/lib/domain/weeklyReview'
import { fakeSupabaseAuth } from '../../api/fakeSupabaseAuth'

// Après minuit dimanche, le Bilan s'en tient à sa semaine (relecture du 05/12). Le serveur range le
// bilan sous le lundi de sa propre date : une demande partie après minuit avec la période de la semaine
// d'avant devenait le bilan de la nouvelle semaine, que la demande de lundi trouvait déjà établi. La
// semaine du 14 au 20 n'était jamais analysée, et le Bilan de lundi montrait la lecture du 7 au 13.
// Cela arrivait quand iOS fermait la web app pendant une analyse partie juste avant minuit, qui
// échouait : rouverte, l'app attendait jusqu'à 300 s ce que le serveur enregistrerait, puis envoyait
// la demande après minuit. Ou quand « Relancer l’analyse » était touché après minuit sur l'écran resté
// au dimanche (la coquille ne change de date qu'au retour dans l'app, App.tsx). Désormais, la demande
// attendue ne part plus, le serveur refuse la période passée, et l'écran resté au dimanche dit de
// quitter l'app puis d'y revenir, au lieu de proposer une relance que le serveur refuserait. Le vrai
// onglet Bilan, le vrai requestReview et le vrai POST /api/review, sur une base en mémoire ; seuls le
// modèle, les données de la semaine et le temps sont simulés. Chaque envoi à /api/review est noté avec
// son heure de départ et la période qu'il porte. La relance de l'app est simulée par un nouveau
// chargement des modules (vi.resetModules).

const anthropic = vi.hoisted(() => ({ callModel: vi.fn() }))
vi.mock('../../../api/_lib/anthropic', () => anthropic)

// La base, commune à la fonction du serveur et aux lectures du téléphone ; chaque bilan garde la
// période qu'il analyse.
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
  loadContext: async (today) => ({
    guard: guard(today),
    history: db.proposals.map(({ kind, target, status, proposedOn }) => ({ kind, target, status, proposedOn })),
  }),
  // Comme la contrainte unique (user_id, week_of) : un second bilan pour la même semaine est refusé.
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
  insertProposals: async (reviewId, accepted) => {
    const proposedOn = parisDay(new Date())
    const rows = accepted.map((proposal, index) => ({
      ...proposal,
      id: `proposition-${db.proposals.length + index + 1}`,
      status: 'pending' as const,
      reviewId,
      proposedOn,
    }))
    db.proposals.push(...rows)
    return rows
  },
}
vi.mock('../../../api/_lib/reviewStore', () => ({ supabaseReviewStore: () => store }))

import { POST } from '../../../api/review'
import { ReviewPage } from '../../../src/features/review/ReviewPage'

const WEEK_PASSED =
  'Le bilan de cette semaine ne peut plus être établi. Quittez l’app, puis revenez-y pour voir celui de la semaine suivante.'

// Chaque envoi à /api/review : la fonction du serveur, qui va au bout quoi qu'il arrive au téléphone.
const calls: Array<Promise<Response>> = []
// Heure de départ (UTC) et période de chaque envoi.
const posts: Array<{ at: string; from: string }> = []
// L'app que iOS va fermer : sa requête atteint le serveur, mais la réponse ne lui revient jamais.
let killedBeforeReply = false
// Les requêtes de l'app fermée, que le module garde en cours d'un test à l'autre : défaites à la fin.
const killedRequests: Array<() => void> = []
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
  calls.length = 0
  posts.length = 0
  killedBeforeReply = false
  localStorage.clear()
  anthropic.callModel.mockReset()
  // La première analyse échoue (modèle surchargé) ; les suivantes lisent la période qu'on leur donne.
  anthropic.callModel.mockRejectedValueOnce(new Error('overloaded_error'))
  anthropic.callModel.mockImplementation(async (_route: string, request: { messages: Array<{ content: string }> }) => ({
    text: '',
    json: { commentary: [request.messages[0].content.split('\n')[0]], proposals: [] },
    stopReason: 'end_turn',
    usage: { inputTokens: 1, outputTokens: 1 },
    model: 'deep',
  }))
  vi.stubGlobal('fetch', (input: string | URL | Request, init?: RequestInit) => {
    if (input !== '/api/review') return jwks(input, init)
    const { summary } = JSON.parse(String(init?.body)) as { summary: WeekStats }
    posts.push({ at: new Date().toISOString(), from: summary.from })
    const server = POST(new Request('http://localhost/api/review', init))
    calls.push(server)
    // L'app fermée par iOS ne reçoit jamais la réponse.
    if (!killedBeforeReply) return server
    return new Promise<Response>((_resolve, reject) => killedRequests.push(() => reject(new TypeError('Load failed'))))
  })
})

afterEach(async () => {
  // Rien ne reste en route d'un test à l'autre : les demandes en cours sont gardées par le module.
  for (const drop of killedRequests.splice(0)) drop()
  for (let turn = 0; turn < 3; turn++) await elapse(305_000)
  vi.stubGlobal('fetch', jwks)
  vi.restoreAllMocks()
})

const elapse = (ms: number) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms)
  })

const settle = () =>
  act(async () => {
    await Promise.allSettled(calls)
  })

/** Périodes que le modèle a reçues, dans l'ordre. */
const modelPeriods = () =>
  anthropic.callModel.mock.calls.map(([, request]) => (request as { messages: Array<{ content: string }> }).messages[0].content.split('\n')[0])

/** Envois partis avec la période d'une autre semaine que celle de leur heure de départ. */
const stalePosts = () => posts.filter(({ at, from }) => from !== reviewPeriod(parisDay(new Date(at))).from)

/**
 * Lundi 21 : chaque bilan enregistré analyse la semaine d'avant son lundi, et l'écran du lundi montre
 * la lecture de la période du 14 au 20. Vérifications souples : chacune dit ce qui est faux.
 */
function expectMondayReadsItsOwnWeek() {
  expect
    .soft(
      db.reviews.filter(({ weekOf, period }) => period !== addDays(weekOf, -7)),
      `envois : ${JSON.stringify(posts)}`,
    )
    .toEqual([])
  expect.soft(db.reviews.find(({ weekOf }) => weekOf === '2026-12-21')?.period).toBe('2026-12-14')
  expect.soft(modelPeriods()).toContain('Période : du 14 décembre 2026 au 20 décembre 2026.')
  expect.soft(screen.queryByText('Semaine du 14 au 20 décembre')).toBeInTheDocument()
  expect.soft(screen.queryByText('Période : du 7 décembre 2026 au 13 décembre 2026.')).not.toBeInTheDocument()
  expect.soft(screen.queryByText('Période : du 14 décembre 2026 au 20 décembre 2026.')).toBeInTheDocument()
}

/** L'écran resté au dimanche dit que sa semaine est passée, sans proposer de relancer l'analyse. */
function expectSundayScreenSaysWeekPassed() {
  expect(screen.getByRole('alert')).toHaveTextContent(WEEK_PASSED)
  expect(screen.queryByRole('button', { name: 'Relancer l’analyse' })).not.toBeInTheDocument()
  expect(screen.queryByText('Analyse de la semaine en cours…')).not.toBeInTheDocument()
  // Rien n'a été enregistré sous la nouvelle semaine.
  expect(db.reviews).toEqual([])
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

/** Dimanche 23 h 57 : l'analyse part, iOS ferme l'app, et cette analyse échoue côté serveur. */
async function killedSundayAnalysis() {
  const sunday = new Date('2026-12-20T22:57:00Z')
  vi.setSystemTime(sunday)
  killedBeforeReply = true
  const first = render(<ReviewPage date={sunday} active onOpenProfile={() => {}} onDiscuss={() => {}} />)
  await screen.findByText('Analyse de la semaine en cours…')
  await vi.waitFor(() => expect(anthropic.callModel).toHaveBeenCalledTimes(1), { timeout: 3_000 })
  await settle()
  expect(db.reviews).toEqual([])
  first.unmount()
  killedBeforeReply = false
}

/** Lundi 7 h 30, l'app revient au premier plan : la coquille passe au lundi (App.tsx). */
async function mondayMorning(view: ReturnType<typeof render>, Page: typeof ReviewPage) {
  const monday = new Date('2026-12-21T06:30:00Z')
  vi.setSystemTime(monday)
  view.rerender(<Page date={monday} active onOpenProfile={() => {}} onDiscuss={() => {}} />)
  for (let turn = 0; turn < 3; turn++) {
    await elapse(2_000)
    await settle()
  }
  await elapse(5_000)
}

test('dimanche 23 h 57, l’analyse échoue pendant que iOS ferme l’app, rouverte à 23 h 58 puis déverrouillée lundi à 0 h : aucun envoi ne part avec la période d’une semaine passée, et lundi a sa propre lecture', async () => {
  await killedSundayAnalysis()

  // Rouverte à 23 h 58 sur l'onglet Bilan : la demande de la période du 7 au 13 attend l'envoi d'avant.
  const relaunchedAt = new Date('2026-12-20T22:58:00Z')
  vi.setSystemTime(relaunchedAt)
  const Relaunched = await relaunchedReviewPage()
  const view = render(<Relaunched date={relaunchedAt} active onOpenProfile={() => {}} onDiscuss={() => {}} />)
  await screen.findByText('Analyse de la semaine en cours…')
  await elapse(1_000)

  // Déverrouillé lundi à 0 h 0 min 35 s : la coquille passe au lundi (App.tsx, visibilitychange).
  const mondayAtMidnight = new Date('2026-12-20T23:00:35Z')
  vi.setSystemTime(mondayAtMidnight)
  view.rerender(<Relaunched date={mondayAtMidnight} active onOpenProfile={() => {}} onDiscuss={() => {}} />)
  for (let second = 0; second < 270; second++) await elapse(1_000)
  await settle()
  await elapse(5_000)

  expectMondayReadsItsOwnWeek()
  // Chaque envoi porte la période de la semaine où il part : c'est sous ce lundi-là que le serveur
  // range le bilan.
  expect(stalePosts()).toEqual([])
})

test('dimanche 23 h 58, rouverte sur le Bilan et laissée affichée après minuit sans verrouiller : l’attente finie, l’écran dit de quitter l’app puis d’y revenir, sans « Relancer l’analyse », et lundi a sa propre lecture', async () => {
  await killedSundayAnalysis()

  const relaunchedAt = new Date('2026-12-20T22:58:00Z')
  vi.setSystemTime(relaunchedAt)
  const Relaunched = await relaunchedReviewPage()
  const view = render(<Relaunched date={relaunchedAt} active onOpenProfile={() => {}} onDiscuss={() => {}} />)
  await screen.findByText('Analyse de la semaine en cours…')
  // L'écran reste affiché jusqu'à lundi 0 h 3 : ni verrouillage ni retour, la coquille garde dimanche.
  // L'attente de l'envoi d'avant finit à 0 h 2.
  for (let second = 0; second < 300; second++) await elapse(1_000)
  await settle()
  await elapse(5_000)

  expectSundayScreenSaysWeekPassed()
  expect(stalePosts()).toEqual([])

  await mondayMorning(view, Relaunched)
  expectMondayReadsItsOwnWeek()
})

test('dimanche 23 h 59, l’analyse échoue, puis « Relancer l’analyse » touché lundi à 0 h 1 sur l’écran resté au dimanche : le serveur refuse la semaine passée, l’écran le dit sans proposer de relancer, et lundi a sa propre lecture', async () => {
  // Sans fermeture de l'app ni attente : l'échec revient aussitôt à l'écran, avec la relance.
  const sunday = new Date('2026-12-20T22:59:00Z')
  vi.setSystemTime(sunday)
  const view = render(<ReviewPage date={sunday} active onOpenProfile={() => {}} onDiscuss={() => {}} />)
  await screen.findByText('L’analyse de la semaine n’a pas abouti.', undefined, { timeout: 3_000 })
  expect(db.reviews).toEqual([])

  // Lundi 0 h 1 : l'app est restée au premier plan, la coquille garde dimanche.
  vi.setSystemTime(new Date('2026-12-20T23:01:00Z'))
  fireEvent.click(screen.getByRole('button', { name: 'Relancer l’analyse' }))
  for (let turn = 0; turn < 3; turn++) {
    await elapse(2_000)
    await settle()
  }

  expectSundayScreenSaysWeekPassed()

  await mondayMorning(view, ReviewPage)
  expectMondayReadsItsOwnWeek()
})
