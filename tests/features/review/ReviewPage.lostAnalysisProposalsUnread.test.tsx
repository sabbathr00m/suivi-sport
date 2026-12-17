import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterAll, afterEach, beforeAll, beforeEach, expect, test, vi } from 'vitest'
import type { GuardContext } from '../../../api/_lib/guards'
import type { ReviewRecord, ReviewStore, StoredProposal } from '../../../api/_lib/reviewStore'
import type { Proposal } from '../../../api/_lib/schemas'
import { parisDay } from '../../../src/lib/domain/week'
import type { ReviewData } from '../../../src/lib/domain/weeklyReview'
import { fakeSupabaseAuth } from '../../api/fakeSupabaseAuth'

// La réponse de l'analyse se perd ; le téléphone relit le bilan enregistré par le serveur, puis les
// propositions (relecture finale du 05/12, suite). Si cette seconde lecture échoue (réseau coupé
// juste après la première, plus longtemps que les trois nouvelles tentatives du client Supabase,
// 1, 2 puis 4 s : ici une seule réponse en échec les résume), la relecture continue au lieu de
// rendre une liste vide : le Bilan ne dit pas « Aucun ajustement proposé cette semaine. » alors que
// la proposition attend une décision. Témoin (relecture du 05/12) : si les propositions restent
// illisibles jusqu'au bout des 300 s où le téléphone relit, le Bilan reste « en cours » jusque-là,
// puis dit l'échec ; « Relancer l’analyse » montre ensuite le bilan établi, sans second appel au
// modèle. Le vrai onglet Bilan, le vrai requestReview et le vrai POST /api/review, sur une base en
// mémoire ; seuls le modèle, les données de la semaine, le réseau et le temps sont simulés.

const anthropic = vi.hoisted(() => ({ callModel: vi.fn() }))
vi.mock('../../../api/_lib/anthropic', () => anthropic)

// La base, commune à la fonction du serveur et aux lectures du téléphone.
const db = vi.hoisted(() => ({ reviews: [] as ReviewRecord[], proposals: [] as StoredProposal[] }))
const session = vi.hoisted(() => ({ token: '' }))
// Le réseau du téléphone : coupé jusqu'à cette heure-là, la coupure qui suivra la prochaine lecture
// du bilan trouvé, et la lecture des propositions seule, coupée jusqu'à cette heure-là.
const network = vi.hoisted(() => ({ downUntil: 0, dropAfterReviewFound: false, proposalsDownUntil: 0 }))
const unreachable = { data: null, error: { message: 'TypeError: Load failed', details: '', hint: '', code: '' } }

vi.mock('../../../src/lib/supabase', () => ({
  supabase: {
    auth: { getSession: async () => ({ data: { session: { access_token: session.token } } }) },
    from: (table: string) => ({
      select: () => ({
        // fetchReview : le bilan d'une semaine.
        eq: (_column: string, weekOf: string) => ({
          maybeSingle: async () => {
            if (Date.now() < network.downUntil) return unreachable
            const found = table === 'weekly_reviews' ? db.reviews.find((review) => review.weekOf === weekOf) : undefined
            if (found && network.dropAfterReviewFound) {
              // Le réseau tombe juste après cette réponse, pour dix secondes.
              network.dropAfterReviewFound = false
              network.downUntil = Date.now() + 10_000
            }
            return { data: found ? { commentary: found.commentary } : null, error: null }
          },
        }),
        // fetchProposals : toutes les propositions, dans l'ordre de leur création.
        order: async () => {
          if (Date.now() < network.downUntil || Date.now() < network.proposalsDownUntil) return unreachable
          return {
            data: (table === 'proposals' ? db.proposals : []).map((proposal) => ({
              id: proposal.id,
              type: proposal.kind,
              content: { target: proposal.target, change: proposal.change },
              reasoning: proposal.rationale,
              status: proposal.status,
              proposed_on: proposal.proposedOn,
            })),
            error: null,
          }
        },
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

// Chaque envoi à /api/review : la fonction du serveur, qui va au bout quoi qu'il arrive au téléphone,
// et la promesse côté iPhone, qu'iOS fait échouer.
const calls: Array<{ server: Promise<Response>; dropOnPhone(): void }> = []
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
  network.downUntil = 0
  network.dropAfterReviewFound = false
  network.proposalsDownUntil = 0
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
    let dropOnPhone = () => {}
    const phone = new Promise<Response>((resolve, reject) => {
      dropOnPhone = () => reject(new TypeError('Load failed'))
      server.then(resolve, reject)
    })
    calls.push({ server, dropOnPhone })
    return phone
  })
})

afterEach(async () => {
  for (let turn = 0; turn < 3; turn++) {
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

async function modelAnswers() {
  await act(async () => {
    for (const answer of gates.splice(0)) answer()
    await Promise.allSettled(calls.map((call) => call.server))
  })
}

test('réponse perdue, puis le réseau tombe juste après la relecture du bilan : la proposition en attente ne disparaît pas derrière « Aucun ajustement proposé cette semaine. »', async () => {
  vi.setSystemTime(monday)
  render(<ReviewPage date={monday} active onOpenProfile={() => {}} onDiscuss={() => {}} />)
  await screen.findByText('Analyse de la semaine en cours…')
  await elapse(0)
  await vi.waitFor(() => expect(anthropic.callModel).toHaveBeenCalledTimes(1), { timeout: 3_000 })

  // iPhone verrouillé, déverrouillé vingt secondes plus tard : la requête a échoué côté téléphone,
  // la fonction du serveur attend toujours le modèle. Le téléphone relit le bilan.
  vi.setSystemTime(new Date('2026-12-21T09:00:20Z'))
  calls[0].dropOnPhone()
  await elapse(0)

  // Le modèle répond ; la relecture suivante trouve le bilan, et le réseau tombe juste après.
  network.dropAfterReviewFound = true
  await modelAnswers()
  await elapse(5_000)
  expect(network.dropAfterReviewFound).toBe(false)

  // Le réseau revient au bout de dix secondes ; Brayan reste sur le Bilan.
  await elapse(15_000)

  expect(screen.getByText(READING)).toBeInTheDocument()
  expect(db.proposals.filter((proposal) => proposal.status === 'pending')).toHaveLength(1)
  expect(screen.queryByText('Aucun ajustement proposé cette semaine.')).not.toBeInTheDocument()
  expect(screen.getByRole('heading', { name: 'Passer à 36 kg' })).toBeInTheDocument()
})

test('témoin : réponse perdue, bilan enregistré, propositions illisibles jusqu’au bout des 300 s, l’échec se dit, puis « Relancer l’analyse » montre le bilan sans second appel au modèle', async () => {
  const user = userEvent.setup({ delay: null })
  vi.setSystemTime(monday)
  render(<ReviewPage date={monday} active onOpenProfile={() => {}} onDiscuss={() => {}} />)
  await screen.findByText('Analyse de la semaine en cours…')
  await elapse(0)
  await vi.waitFor(() => expect(anthropic.callModel).toHaveBeenCalledTimes(1), { timeout: 3_000 })

  // iPhone verrouillé vingt secondes : la réponse se perd ; les propositions ne se lisent plus
  // pendant six minutes, le bilan, lui, se lit.
  vi.setSystemTime(new Date('2026-12-21T09:00:20Z'))
  network.proposalsDownUntil = Date.parse('2026-12-21T09:06:20Z')
  calls[0].dropOnPhone()
  await elapse(0)
  await modelAnswers()
  expect(db.reviews).toHaveLength(1)

  // Pendant les 300 s, le Bilan reste « en cours », sans lecture ni « Aucun ajustement ».
  await elapse(100_000)
  expect(screen.getByText('Analyse de la semaine en cours…')).toBeInTheDocument()
  expect(screen.queryByText(READING)).not.toBeInTheDocument()
  expect(screen.queryByText('Aucun ajustement proposé cette semaine.')).not.toBeInTheDocument()

  // Au-delà : l'échec se dit, alors que le bilan est établi en base.
  await elapse(210_000)
  expect(screen.getByRole('alert')).toHaveTextContent('L’analyse de la semaine n’a pas abouti.')
  expect(screen.queryByText(READING)).not.toBeInTheDocument()

  // La lecture revient ; « Relancer l’analyse » relit le bilan établi, sans nouvel appel.
  await elapse(60_000)
  await user.click(screen.getByRole('button', { name: 'Relancer l’analyse' }))
  expect(await screen.findByText(READING)).toBeInTheDocument()
  expect(screen.getByRole('heading', { name: 'Passer à 36 kg' })).toBeInTheDocument()
  expect(anthropic.callModel).toHaveBeenCalledTimes(1)
  expect(calls).toHaveLength(1)
})
