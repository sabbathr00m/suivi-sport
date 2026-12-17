import { act, render, screen } from '@testing-library/react'
import { afterAll, afterEach, beforeAll, beforeEach, expect, test, vi } from 'vitest'
import type { GuardContext } from '../../../api/_lib/guards'
import type { ReviewRecord, ReviewStore, StoredProposal } from '../../../api/_lib/reviewStore'
import type { Proposal } from '../../../api/_lib/schemas'
import { parisDay } from '../../../src/lib/domain/week'
import type { ReviewData } from '../../../src/lib/domain/weeklyReview'
import { fakeSupabaseAuth } from '../../api/fakeSupabaseAuth'

// Pendant l'analyse de la semaine, iOS ferme la web app restée en arrière-plan (appareil photo, autre
// app gourmande) ; rouverte, elle reprend sur l'onglet Bilan (useNavigation garde l'onglet dans
// l'adresse). La demande en cours est notée sur l'appareil : le Bilan relancé relit le bilan que le
// serveur enregistre au lieu de renvoyer la demande, qui paierait un second appel au modèle pendant
// que le premier travaille encore ; rouverte lundi à 0 h, la demande de la nouvelle semaine attend
// celle de dimanche, et la même proposition n'est pas enregistrée deux fois (relecture finale du
// 05/12, BILAN-3, et BILAN-2 au changement de semaine). Le vrai onglet Bilan, le vrai requestReview
// et le vrai POST /api/review, sur une base en mémoire ; seuls le modèle, les données de la semaine
// et le temps sont simulés. La relance de l'app est simulée par un nouveau chargement des modules de
// l'app (vi.resetModules).

const anthropic = vi.hoisted(() => ({ callModel: vi.fn() }))
vi.mock('../../../api/_lib/anthropic', () => anthropic)

// La base, commune à la fonction du serveur et aux lectures du téléphone.
const db = vi.hoisted(() => ({ reviews: [] as ReviewRecord[], proposals: [] as StoredProposal[] }))
const session = vi.hoisted(() => ({ token: '' }))

vi.mock('../../../src/lib/supabase', () => ({
  supabase: {
    auth: { getSession: async () => ({ data: { session: { access_token: session.token } } }) },
    from: (table: string) => ({
      select: () => ({
        // fetchReview : le bilan d'une semaine.
        eq: (_column: string, weekOf: string) => ({
          maybeSingle: async () => {
            const found = table === 'weekly_reviews' ? db.reviews.find((review) => review.weekOf === weekOf) : undefined
            return { data: found ? { commentary: found.commentary } : null, error: null }
          },
        }),
        // fetchProposals : toutes les propositions, dans l'ordre de leur création.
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
  // Comme l'unicité (user_id, week_of) : un second bilan de la même semaine est refusé.
  saveReview: async (review) => {
    if (db.reviews.some((known) => known.weekOf === review.weekOf)) return null
    const record = { id: `bilan-${db.reviews.length + 1}`, weekOf: review.weekOf, createdAt: new Date().toISOString(), commentary: review.commentary }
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

const READING = 'Une séance sur quatre, la presse reste à 40 kg.'
const deload: Proposal = {
  kind: 'load',
  target: 'presse-cuisses',
  change: { loadKg: 36 },
  rationale: 'Trois séances à 40 kg sans valider : redescendre à 36 kg pour reconstruire.',
}

// Chaque envoi à /api/review : la fonction du serveur, qui va au bout quoi qu'il arrive au téléphone.
const calls: Array<Promise<Response>> = []
// Le modèle met des dizaines de secondes : chaque réponse attend qu'on la libère.
const gates: Array<() => void> = []
let jwks: typeof fetch

// Lundi 21 décembre 2026, 10 h à Paris.
const monday = new Date('2026-12-21T09:00:00Z')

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
  db.reviews = []
  db.proposals = []
  calls.length = 0
  gates.length = 0
  anthropic.callModel.mockReset()
  anthropic.callModel.mockImplementation(
    () =>
      new Promise((resolve) => {
        gates.push(() =>
          resolve({
            text: '',
            json: { commentary: [READING], proposals: [deload] },
            stopReason: 'end_turn',
            usage: { inputTokens: 1, outputTokens: 1 },
            model: 'deep',
          }),
        )
      }),
  )
  vi.stubGlobal('fetch', (input: string | URL | Request, init?: RequestInit) => {
    if (input !== '/api/review') return jwks(input, init)
    const server = POST(new Request('http://localhost/api/review', init))
    calls.push(server)
    return server
  })
})

afterEach(async () => {
  // Rien ne reste en route d'un test à l'autre : les demandes en cours sont gardées par le module.
  for (let round = 0; round < 3; round++) {
    await modelAnswers()
    await elapse(305_000)
  }
  vi.stubGlobal('fetch', jwks)
  vi.restoreAllMocks()
})

const elapse = (ms: number) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms)
  })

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

/** Toute demande partie du téléphone a atteint le modèle, qui n'a pas encore répondu. */
async function everyRequestAtTheModel() {
  await elapse(0)
  await vi.waitFor(() => expect(anthropic.callModel).toHaveBeenCalledTimes(calls.length), { timeout: 3_000 })
}

/** Le modèle répond à chaque analyse demandée, et chaque fonction du serveur va au bout. */
async function modelAnswers() {
  await act(async () => {
    for (const answer of gates.splice(0)) answer()
    await Promise.allSettled(calls)
  })
}

test('iOS ferme la web app pendant l’analyse et elle rouvre sur le Bilan : un seul appel payé au modèle pour la semaine', async () => {
  // Lundi 10 h : Brayan ouvre le Bilan, l'analyse part et attend le modèle.
  vi.setSystemTime(monday)
  const first = render(<ReviewPage date={monday} active onOpenProfile={() => {}} onDiscuss={() => {}} />)
  await screen.findByText('Analyse de la semaine en cours…')
  await everyRequestAtTheModel()
  expect(anthropic.callModel).toHaveBeenCalledTimes(1)

  // Il passe à l'appareil photo ; iOS ferme la web app. Rouverte 30 s plus tard, elle repart de zéro
  // sur l'onglet Bilan, pendant que la fonction du serveur attend toujours le modèle.
  first.unmount()
  vi.setSystemTime(new Date('2026-12-21T09:00:30Z'))
  const Relaunched = await relaunchedReviewPage()
  render(<Relaunched date={monday} active onOpenProfile={() => {}} onDiscuss={() => {}} />)
  await screen.findByText('Analyse de la semaine en cours…')
  await elapse(1_000)
  await everyRequestAtTheModel()

  // Le modèle répond ; la lecture arrive.
  await modelAnswers()
  await elapse(5_000)
  expect(await screen.findByText(READING)).toBeInTheDocument()

  expect(db.reviews.map((review) => review.weekOf)).toEqual(['2026-12-21'])
  expect(anthropic.callModel).toHaveBeenCalledTimes(1)
})

test('dimanche 23 h 59, iOS ferme la web app pendant l’analyse et elle rouvre lundi à 0 h : la même proposition n’est pas enregistrée deux fois', async () => {
  // Dimanche 20 décembre, 23 h 59 min 50 s à Paris : l'analyse de la période du 7 au 13 part.
  const sunday = new Date('2026-12-20T22:59:50Z')
  vi.setSystemTime(sunday)
  const first = render(<ReviewPage date={sunday} active onOpenProfile={() => {}} onDiscuss={() => {}} />)
  await screen.findByText('Analyse de la semaine en cours…')
  await everyRequestAtTheModel()
  expect(anthropic.callModel).toHaveBeenCalledTimes(1)

  // iOS ferme la web app ; rouverte lundi à 0 h 0 min 35 s, elle demande le bilan de la nouvelle
  // semaine pendant que la fonction de dimanche attend toujours le modèle.
  first.unmount()
  const mondayAtMidnight = new Date('2026-12-20T23:00:35Z')
  vi.setSystemTime(mondayAtMidnight)
  const Relaunched = await relaunchedReviewPage()
  render(<Relaunched date={mondayAtMidnight} active onOpenProfile={() => {}} onDiscuss={() => {}} />)
  // Le modèle répond au fil de l'eau, et le temps passe pour les relectures.
  for (let round = 0; round < 3; round++) {
    await everyRequestAtTheModel()
    await modelAnswers()
    await elapse(5_000)
  }

  expect(db.reviews.map((review) => review.weekOf)).toEqual(['2026-12-14', '2026-12-21'])
  expect(
    db.proposals.filter((proposal) => proposal.status === 'pending' && proposal.kind === 'load' && proposal.target === 'presse-cuisses'),
  ).toHaveLength(1)
})
