import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterAll, afterEach, beforeAll, beforeEach, expect, test, vi } from 'vitest'
import type { GuardContext } from '../../../api/_lib/guards'
import type { ReviewRecord, ReviewStore, StoredProposal } from '../../../api/_lib/reviewStore'
import type { Proposal } from '../../../api/_lib/schemas'
import { parisDay } from '../../../src/lib/domain/week'
import type { ReviewData } from '../../../src/lib/domain/weeklyReview'
import { fakeSupabaseAuth } from '../../api/fakeSupabaseAuth'

// L'analyse de la semaine dont la réponse se perd en route (relecture finale du 05/12, BILAN-2 et
// BILAN-3) : iPhone verrouillé pendant l'analyse, ou réseau coupé. La fonction du serveur va au bout
// et paie son appel au modèle ; le téléphone relit le bilan qu'elle enregistre, jusqu'à 300 s après
// l'envoi, au lieu de le redemander. Ni le retour sur l'onglet, ni « Relancer l’analyse », ni un
// écran remonté ne paient un second appel, et la demande de la semaine suivante attend : la même
// proposition n'est pas enregistrée deux fois. Le vrai onglet Bilan, le vrai requestReview et le vrai
// POST /api/review, sur une base en mémoire qui se comporte comme la vraie ; seuls le modèle, dont
// chaque réponse attend qu'on la libère, les données de la semaine et le temps sont simulés.

const anthropic = vi.hoisted(() => ({ callModel: vi.fn() }))
vi.mock('../../../api/_lib/anthropic', () => anthropic)

// La base, commune à la fonction du serveur et aux lectures du téléphone.
const db = vi.hoisted(() => ({ reviews: [] as ReviewRecord[], proposals: [] as StoredProposal[] }))
const session = vi.hoisted(() => ({ token: '' }))
// La dernière synchronisation de la montre, pour le test qui en a une.
const watch = vi.hoisted(() => ({ lastSyncAt: null as string | null }))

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
// Trois séances à 40 kg sans valider : une stagnation, de quoi demander un bilan chaque semaine.
const stagnating = (today: string): ReviewData => ({
  today,
  programWeekdays: [1, 2, 3, 4],
  proteinTargetG: 120,
  sessions: presseAt40.map(({ day }) => ({ day, programDayId: 'd1', status: 'partial' as const })),
  exercises: [{ slug: 'presse-cuisses', name: 'Presse à cuisses', entries: presseAt40 }],
  nutrition: [],
  weighIns: [],
  waists: [],
  ...(watch.lastSyncAt !== null && { health: { daily: [], nights: [], workouts: [], lastSyncAt: watch.lastSyncAt } }),
})

// Seules les données de la semaine sont simulées : propositions et bilan se lisent dans la base.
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
  // Comme la vraie base : les propositions en attente sont lues au chargement du contexte, avant le modèle.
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

// Chaque envoi à /api/review : la fonction du serveur, qui va au bout quoi qu'il arrive au téléphone
// (`null` si l'envoi ne l'a pas atteinte), et la promesse côté iPhone, qu'iOS fait échouer.
const calls: Array<{ server: Promise<Response> | null; dropOnPhone(): void }> = []
// Le modèle met des dizaines de secondes : chaque réponse attend qu'on la libère.
const gates: Array<() => void> = []
// Le prochain envoi n'atteint pas le serveur : le réseau était déjà coupé.
let lostBeforeServer = false
let jwks: typeof fetch

// Lundi 21 décembre 2026, 10 h à Paris.
const monday = new Date('2026-12-21T09:00:00Z')

// Une seule paire de clés pour tout le fichier : le serveur garde en cache les clés du projet.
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
  watch.lastSyncAt = null
  lostBeforeServer = false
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
    if (lostBeforeServer) {
      lostBeforeServer = false
      calls.push({ server: null, dropOnPhone: () => {} })
      return Promise.reject(new TypeError('Load failed'))
    }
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
  // Rien ne reste en route d'un test à l'autre : les demandes en cours sont gardées par le module.
  for (let round = 0; round < 3; round++) {
    await modelAnswers()
    await elapse(305_000)
  }
  vi.stubGlobal('fetch', jwks)
  vi.restoreAllMocks()
})

const page = (date: Date, active = true) => (
  <ReviewPage date={date} active={active} onOpenProfile={() => {}} onDiscuss={() => {}} />
)

/** Le temps passe : les relectures du bilan prévues d'ici là partent, et l'écran se met à jour. */
const elapse = (ms: number) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms)
  })

/** Toute demande partie du téléphone a atteint le modèle, qui n'a pas encore répondu. */
async function everyRequestAtTheModel() {
  await elapse(0)
  await vi.waitFor(
    () => expect(anthropic.callModel).toHaveBeenCalledTimes(calls.filter((call) => call.server !== null).length),
    { timeout: 3_000 },
  )
}

/** Le modèle répond à chaque analyse demandée, et chaque fonction du serveur va au bout. */
async function modelAnswers() {
  await act(async () => {
    for (const answer of gates.splice(0)) answer()
    await Promise.allSettled(calls.map((call) => call.server))
  })
}

/** Le modèle répond au fil de l'eau, et le temps passe pour les relectures, jusqu'à ce que plus rien ne parte. */
async function answerEveryAnalysis() {
  for (let round = 0; round < 3; round++) {
    await everyRequestAtTheModel()
    await modelAnswers()
    await elapse(5_000)
  }
}

/** iPhone verrouillé puis déverrouillé vingt secondes plus tard : la requête a échoué côté téléphone. */
async function lockedDuringAnalysis() {
  vi.setSystemTime(new Date('2026-12-21T09:00:20Z'))
  calls[0].dropOnPhone()
  await act(async () => {
    document.dispatchEvent(new Event('visibilitychange'))
  })
  await elapse(0)
}

const pendingDeloads = () =>
  db.proposals.filter((proposal) => proposal.status === 'pending' && proposal.kind === 'load' && proposal.target === 'presse-cuisses')

test('réponse perdue pendant que l’iPhone est verrouillé, puis retour sur le Bilan : un seul appel payé au modèle, et la lecture enregistrée arrive', async () => {
  // Lundi 10 h : Brayan ouvre le Bilan, l'analyse part.
  vi.setSystemTime(monday)
  const view = render(page(monday))
  await screen.findByText('Analyse de la semaine en cours…')
  await everyRequestAtTheModel()

  // Il passe sur Aujourd'hui pendant l'analyse et verrouille l'iPhone ; la fonction attend le modèle.
  view.rerender(page(monday, false))
  await lockedDuringAnalysis()

  // Il revient sur l'onglet Bilan : rien ne repart.
  view.rerender(page(monday))
  await everyRequestAtTheModel()
  expect(anthropic.callModel).toHaveBeenCalledTimes(1)
  expect(screen.getByText('Analyse de la semaine en cours…')).toBeInTheDocument()

  // Le modèle répond enfin ; les relectures du téléphone s'espacent jusqu'à 5 s, la suivante trouve
  // le bilan enregistré.
  await modelAnswers()
  await elapse(5_000)

  expect(await screen.findByText(READING)).toBeInTheDocument()
  expect(screen.getByRole('heading', { name: 'Passer à 36 kg' })).toBeInTheDocument()
  expect(screen.queryByText('Analyse de la semaine en cours…')).not.toBeInTheDocument()
  expect(db.reviews.map((review) => review.weekOf)).toEqual(['2026-12-21'])
  expect(calls).toHaveLength(1)
})

test('réponse perdue, resté sur le Bilan : « Relancer l’analyse » n’est pas proposé tant que le serveur peut travailler, et la lecture arrive sans second appel', async () => {
  vi.setSystemTime(monday)
  render(page(monday))
  await screen.findByText('Analyse de la semaine en cours…')
  await everyRequestAtTheModel()

  await lockedDuringAnalysis()
  expect(screen.queryByRole('button', { name: 'Relancer l’analyse' })).not.toBeInTheDocument()
  expect(screen.getByText('Analyse de la semaine en cours…')).toBeInTheDocument()

  // Une seconde plus tard, le modèle n'a toujours pas répondu : la relecture ne trouve rien, l'analyse
  // reste en cours.
  await elapse(1_000)
  expect(screen.queryByRole('button', { name: 'Relancer l’analyse' })).not.toBeInTheDocument()
  expect(screen.getByText('Analyse de la semaine en cours…')).toBeInTheDocument()

  // Il répond ; la relecture suivante trouve le bilan.
  await modelAnswers()
  await elapse(5_000)

  expect(await screen.findByText(READING)).toBeInTheDocument()
  expect(screen.getByRole('heading', { name: 'Passer à 36 kg' })).toBeInTheDocument()
  expect(anthropic.callModel).toHaveBeenCalledTimes(1)
  expect(calls).toHaveLength(1)
})

test('réponse perdue, puis le Bilan remonté : le nouvel écran attend la demande encore en cours, sans second appel', async () => {
  vi.setSystemTime(monday)
  const first = render(page(monday))
  await screen.findByText('Analyse de la semaine en cours…')
  await everyRequestAtTheModel()

  // Pendant l'attente, l'écran du Bilan est recréé (la coquille remontée) : il redemande le bilan.
  await lockedDuringAnalysis()
  first.unmount()
  render(page(monday))
  await screen.findByText('Analyse de la semaine en cours…')
  await everyRequestAtTheModel()
  expect(anthropic.callModel).toHaveBeenCalledTimes(1)

  await modelAnswers()
  await elapse(5_000)

  expect(await screen.findByText(READING)).toBeInTheDocument()
  expect(screen.getByRole('heading', { name: 'Passer à 36 kg' })).toBeInTheDocument()
  expect(calls).toHaveLength(1)
})

test('l’envoi n’a pas atteint le serveur : « Relancer l’analyse » n’apparaît qu’au bout des 300 s où il aurait pu travailler, et la relance envoie de nouveau', async () => {
  const user = userEvent.setup({ delay: null })
  vi.setSystemTime(monday)
  lostBeforeServer = true
  render(page(monday))
  await elapse(0)

  // L'envoi a échoué sans rien atteindre ; le téléphone ne peut pas le savoir, il relit le bilan.
  expect(calls).toHaveLength(1)
  expect(anthropic.callModel).not.toHaveBeenCalled()
  expect(screen.queryByRole('button', { name: 'Relancer l’analyse' })).not.toBeInTheDocument()
  expect(screen.getByText('Analyse de la semaine en cours…')).toBeInTheDocument()

  // 299 s après l'envoi, la fonction du serveur pourrait encore tourner : toujours en cours.
  await elapse(299_000)
  expect(screen.getByText('Analyse de la semaine en cours…')).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Relancer l’analyse' })).not.toBeInTheDocument()

  // Au-delà de 300 s (et de la dernière attente entre deux relectures), rien n'est venu : l'échec se dit.
  await elapse(5_000)
  expect(screen.getByRole('alert')).toHaveTextContent('L’analyse de la semaine n’a pas abouti.')
  await user.click(screen.getByRole('button', { name: 'Relancer l’analyse' }))

  // La relance part, et cette fois atteint le serveur.
  await everyRequestAtTheModel()
  expect(calls).toHaveLength(2)
  await modelAnswers()

  expect(await screen.findByText(READING)).toBeInTheDocument()
  expect(anthropic.callModel).toHaveBeenCalledTimes(1)
})

test('dimanche 23 h 59, iPhone verrouillé pendant l’analyse et repris lundi à 0 h : la même proposition n’est pas enregistrée deux fois', async () => {
  // Dimanche 20 décembre, 23 h 59 min 50 s à Paris : le Bilan s'ouvre, l'analyse de la période du 7 au 13 part.
  const sunday = new Date('2026-12-20T22:59:50Z')
  vi.setSystemTime(sunday)
  const view = render(page(sunday))
  await screen.findByText('Analyse de la semaine en cours…')
  await everyRequestAtTheModel()

  // iPhone verrouillé, déverrouillé lundi à 0 h 0 min 35 s : la requête a échoué côté téléphone, la
  // fonction du serveur attend toujours le modèle. La coquille passe au lundi (App.tsx).
  const mondayAtMidnight = new Date('2026-12-20T23:00:35Z')
  vi.setSystemTime(mondayAtMidnight)
  calls[0].dropOnPhone()
  view.rerender(page(mondayAtMidnight))
  await answerEveryAnalysis()

  // Plus tard dans la matinée, Brayan passe sur Aujourd'hui puis revient sur le Bilan, qui se relit.
  vi.setSystemTime(new Date('2026-12-21T07:30:00Z'))
  view.rerender(page(mondayAtMidnight, false))
  view.rerender(page(mondayAtMidnight))
  await elapse(0)

  expect(db.reviews.map((review) => review.weekOf)).toEqual(['2026-12-14', '2026-12-21'])
  expect(pendingDeloads()).toHaveLength(1)
  expect(screen.getAllByRole('heading', { name: 'Passer à 36 kg' })).toHaveLength(1)
})

test('montre synchronisée dimanche : « Établir le bilan sans attendre », touché lundi à 0 h pendant l’analyse de dimanche, n’enregistre pas deux fois la même proposition', async () => {
  const user = userEvent.setup({ delay: null })
  // La montre a envoyé dimanche à 7 h : dimanche soir, le Bilan n'attend rien ; lundi à 0 h, il attend
  // l'envoi du jour.
  watch.lastSyncAt = '2026-12-20T06:00:00.000Z'
  const sunday = new Date('2026-12-20T22:59:50Z')
  vi.setSystemTime(sunday)
  const view = render(page(sunday))
  await screen.findByText('Analyse de la semaine en cours…')
  await everyRequestAtTheModel()

  // Déverrouillé lundi à 0 h 0 min 35 s, pendant l'analyse de dimanche : le Bilan attend la montre,
  // et Brayan n'attend pas.
  const mondayAtMidnight = new Date('2026-12-20T23:00:35Z')
  vi.setSystemTime(mondayAtMidnight)
  calls[0].dropOnPhone()
  view.rerender(page(mondayAtMidnight))
  await user.click(await screen.findByRole('button', { name: 'Établir le bilan sans attendre' }))
  await answerEveryAnalysis()

  vi.setSystemTime(new Date('2026-12-21T07:30:00Z'))
  view.rerender(page(mondayAtMidnight, false))
  view.rerender(page(mondayAtMidnight))
  await elapse(0)

  expect(db.reviews.map((review) => review.weekOf)).toEqual(['2026-12-14', '2026-12-21'])
  expect(pendingDeloads()).toHaveLength(1)
  expect(screen.getAllByRole('heading', { name: 'Passer à 36 kg' })).toHaveLength(1)
})
