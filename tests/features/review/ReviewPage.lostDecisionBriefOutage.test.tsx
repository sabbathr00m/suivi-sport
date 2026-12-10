import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import type { ReviewData } from '../../../src/lib/domain/weeklyReview'

// Une décision du Bilan restée sans réponse pendant une courte coupure du réseau (relecture du 05/12) :
// bascule Wi-Fi / 4G dans la salle juste après « Accepter » ou « Refuser ». La décision passe en base,
// sa réponse se perd, et la relecture de la décision part pendant la coupure. L'échec se dit
// aussitôt, sans les sept secondes de boutons figés des nouvelles tentatives d'une lecture (1, 2 puis
// 4 s), puis la base est relue en arrière-plan, avec ces nouvelles tentatives : la carte montre
// d'elle-même la décision gardée, sauf si un autre geste a été fait sur la carte entre-temps. Avant,
// la carte disait « La décision n’a pas été enregistrée. » alors que la base l'avait gardée, jusqu'à
// un second geste ou un retour sur l'onglet. Le vrai onglet Bilan et le vrai client Supabase, sur un
// faux PostgREST défini ici, comme celui de ReviewPage.lostDecisionReply.test.tsx (filtres `eq.`,
// accept_proposal exécutée comme la base), coupé jusqu'à une heure donnée ; seuls les données de la
// semaine et le temps sont simulés.

type ProposalRow = {
  id: string
  type: 'load'
  content: { target: string; change: { loadKg: number } }
  reasoning: string
  status: 'pending' | 'accepted' | 'rejected'
  proposed_on: string
  decided_at: string | null
  created_at: string
}

const db = vi.hoisted(() => ({
  proposals: [] as ProposalRow[],
  reviews: [] as Array<{ week_of: string; commentary: string[] }>,
  programVersions: 1,
  /** Réseau coupé jusqu'à cette heure-là (horloge simulée). */
  downUntil: 0,
  /** La prochaine écriture passe en base, puis le réseau coupe pendant ce nombre de millisecondes. */
  outageAfterNextWrite: 0,
}))

vi.mock('../../../src/lib/supabase', async () => {
  const { createClient } = await import('@supabase/supabase-js')
  type Row = Record<string, unknown>
  const pick = (columns: string[]) => (row: Row) => Object.fromEntries(columns.map((column) => [column, row[column]]))
  // Comme `raise exception` dans la fonction : code P0001, statut 400.
  const refusal = (message: string) => Response.json({ code: 'P0001', message, details: null, hint: null }, { status: 400 })

  /** La requête, telle que la base l'exécute. */
  function execute(url: URL, method: string, init?: RequestInit): Response {
    if (method === 'POST' && url.pathname.endsWith('/rpc/accept_proposal')) {
      const { p_proposal_id: id } = JSON.parse(String(init?.body)) as { p_proposal_id: string }
      const row = db.proposals.find((proposal) => proposal.id === id)
      if (!row) return refusal('Proposition introuvable.')
      if (row.status !== 'pending') return refusal('Cette proposition a déjà été décidée.')
      row.status = 'accepted'
      row.decided_at = new Date().toISOString()
      db.programVersions += 1
      return new Response(null, { status: 204 })
    }
    const tables: Record<string, Row[]> = { proposals: db.proposals, weekly_reviews: db.reviews }
    const rows = tables[url.pathname.split('/').at(-1) ?? '']
    if (!rows) return Response.json({ message: `Inattendu : ${method} ${url.pathname}` }, { status: 404 })
    const filters = [...url.searchParams].filter(([key]) => key !== 'select' && key !== 'order')
    const matches = (row: Row) => filters.every(([column, value]) => value === `eq.${String(row[column])}`)
    const columns = (url.searchParams.get('select') ?? '').split(',')
    if (method === 'PATCH') {
      const touched = rows.filter(matches)
      for (const row of touched) Object.assign(row, JSON.parse(String(init?.body)))
      // Sans `return=representation`, PostgREST répond 204, qu'une ligne ait changé ou non.
      const representation = new Headers(init?.headers).get('prefer')?.includes('return=representation')
      return representation ? Response.json(touched.map(pick(columns))) : new Response(null, { status: 204 })
    }
    return Response.json(rows.filter(matches).map(pick(columns)))
  }

  async function fetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
    const url = new URL(input instanceof Request ? input.url : String(input))
    const method = init?.method ?? 'GET'
    // Safari rejette la requête : « TypeError: Load failed ».
    if (Date.now() < db.downUntil) throw new TypeError('Load failed')
    const response = execute(url, method, init)
    if (method !== 'GET' && db.outageAfterNextWrite > 0) {
      // La transaction est validée ; le réseau coupe avant que la réponse n'arrive.
      db.downUntil = Date.now() + db.outageAfterNextWrite
      db.outageAfterNextWrite = 0
      throw new TypeError('Load failed')
    }
    return response
  }

  return {
    supabase: createClient('http://supabase.test', 'cle-publique', {
      global: { fetch },
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    }),
  }
})

const presseAt40 = ['2026-11-30', '2026-12-07', '2026-12-14'].map((day) => ({ day, load: 40, allRepsCompleted: false }))
// Trois séances à 40 kg sans valider : la stagnation qui a valu la proposition « Passer à 36 kg ».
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

// Les propositions et le bilan se lisent par le vrai client ; seules les données de la semaine sont simulées.
vi.mock('../../../src/features/review/reviewApi', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/features/review/reviewApi')>()),
  fetchReviewData: async (today: string) => ({ data: stagnating(today), names: { 'presse-cuisses': 'Presse à cuisses' } }),
}))

import { ReviewPage } from '../../../src/features/review/ReviewPage'

// Lundi 21 décembre 2026, 10 h à Paris : le bilan de la semaine est établi, la proposition attend.
const monday = new Date('2026-12-21T09:00:00Z')

beforeEach(() => {
  // Le client Supabase attend entre deux tentatives d'une lecture qui échoue : le temps est simulé,
  // et avance aussi de lui-même pour l'écran.
  vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'], shouldAdvanceTime: true })
  vi.setSystemTime(monday)
  db.proposals = [
    {
      id: 'p1',
      type: 'load',
      content: { target: 'presse-cuisses', change: { loadKg: 36 } },
      reasoning: 'Trois séances à 40 kg sans valider : redescendre à 36 kg pour reconstruire.',
      status: 'pending',
      proposed_on: '2026-12-21',
      decided_at: null,
      created_at: '2026-12-21T08:00:00Z',
    },
  ]
  db.reviews = [{ week_of: '2026-12-21', commentary: ['Une séance sur quatre, la presse reste à 40 kg.'] }]
  db.programVersions = 1
  db.downUntil = 0
  db.outageAfterNextWrite = 0
})

afterEach(() => {
  vi.useRealTimers()
})

async function proposalCard() {
  render(<ReviewPage date={monday} active onOpenProfile={() => {}} onDiscuss={() => {}} />)
  return screen.findByRole('region', { name: /Presse à cuisses/ })
}

const saving = (card: HTMLElement) =>
  within(card)
    .queryAllByRole('button', { name: /^(Accepter|Refuser)$/ })
    .some((button) => button.hasAttribute('disabled'))

/** Le temps passe par dixièmes de seconde jusqu'à ce que la carte ait fini d'enregistrer ; rend l'attente. */
async function decisionShown(card: HTMLElement): Promise<number> {
  const start = Date.now()
  for (let step = 0; step < 200 && saving(card); step++) {
    await act(async () => {
      await vi.advanceTimersByTimeAsync(100)
    })
  }
  expect(saving(card)).toBe(false)
  return Date.now() - start
}

async function wait(ms: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms)
  })
}

test('témoin : « Accepter » hors réseau pour une minute, l’échec se dit aussitôt, sans attendre les nouvelles tentatives d’une lecture', async () => {
  const user = userEvent.setup({ delay: null })
  const card = await proposalCard()

  // Le réseau coupe avant le geste : la décision n'atteint pas la base.
  db.downUntil = Date.now() + 60_000
  await user.click(within(card).getByRole('button', { name: 'Accepter' }))

  expect(await decisionShown(card)).toBeLessThan(1_000)
  expect(within(card).getByRole('alert')).toHaveTextContent('La décision n’a pas été enregistrée.')

  // Le réseau revient : rien n'a changé en base, l'échec reste dit et les boutons restent là.
  await wait(61_000)
  expect(within(card).getByRole('alert')).toHaveTextContent('La décision n’a pas été enregistrée.')
  expect(within(card).getByRole('button', { name: 'Accepter' })).toBeEnabled()
  expect(db.proposals[0].status).toBe('pending')
  expect(db.programVersions).toBe(1)
})

test('témoin : coupure de deux secondes avant que « Refuser » n’atteigne la base, l’échec reste dit une fois la base relue', async () => {
  const user = userEvent.setup({ delay: null })
  const card = await proposalCard()

  db.downUntil = Date.now() + 2_000
  await user.click(within(card).getByRole('button', { name: 'Refuser' }))
  expect(await decisionShown(card)).toBeLessThan(1_000)

  // La relecture en arrière-plan aboutit (3 s) et trouve la proposition en attente : rien à corriger.
  await wait(10_000)
  expect(within(card).getByRole('alert')).toHaveTextContent('La décision n’a pas été enregistrée.')
  expect(within(card).queryByText('Refusée')).not.toBeInTheDocument()
  expect(db.proposals[0].status).toBe('pending')
})

test.each([
  ['Accepter', 'Acceptée : nouvelle version du programme', 'accepted', 2],
  ['Refuser', 'Refusée', 'rejected', 1],
] as const)(
  '« %s » sans réponse, coupure de deux secondes : l’échec se dit aussitôt, puis la carte montre la décision passée en base',
  async (button, shown, status, programVersions) => {
    const user = userEvent.setup({ delay: null })
    const card = await proposalCard()

    db.outageAfterNextWrite = 2_000
    await user.click(within(card).getByRole('button', { name: button }))
    expect(await decisionShown(card)).toBeLessThan(1_000)
    expect(within(card).getByRole('alert')).toHaveTextContent('La décision n’a pas été enregistrée.')

    // Le réseau revient pendant les nouvelles tentatives de la relecture : la carte se met à jour seule.
    await wait(10_000)
    expect(within(card).queryByRole('alert')).not.toBeInTheDocument()
    expect(within(card).getByText(shown)).toBeInTheDocument()
    expect(db.proposals[0].status).toBe(status)
    expect(db.programVersions).toBe(programVersions)
  },
)

test('« Accepter » sans réponse, coupure de cinq secondes : la carte montre l’acceptation dès la tentative de 7 s', async () => {
  const user = userEvent.setup({ delay: null })
  const card = await proposalCard()

  db.outageAfterNextWrite = 5_000
  await user.click(within(card).getByRole('button', { name: 'Accepter' }))
  expect(await decisionShown(card)).toBeLessThan(1_000)

  // La relecture tente à 0, 1, 3 puis 7 s : à 5,5 s, le réseau est revenu, la carte attend encore.
  await wait(5_500)
  expect(within(card).getByRole('alert')).toHaveTextContent('La décision n’a pas été enregistrée.')

  await wait(2_500)
  expect(within(card).queryByRole('alert')).not.toBeInTheDocument()
  expect(within(card).getByText('Acceptée : nouvelle version du programme')).toBeInTheDocument()
  expect(db.programVersions).toBe(2)
})

test('témoin : « Accepter » sans réponse, puis « Refuser » une fois le réseau revenu, la relecture de l’acceptation n’efface pas ce que dit le refus', async () => {
  const user = userEvent.setup({ delay: null })
  const card = await proposalCard()

  db.outageAfterNextWrite = 2_000
  await user.click(within(card).getByRole('button', { name: 'Accepter' }))
  await decisionShown(card)

  // 2,5 s : le réseau est revenu, la relecture de l'acceptation attend sa tentative de 3 s. La carte
  // disant que rien n'a été enregistré, il se ravise : « Refuser ».
  await wait(2_500)
  await user.click(within(card).getByRole('button', { name: 'Refuser' }))
  await decisionShown(card)
  expect(within(card).getByRole('alert')).toHaveTextContent('Cette proposition avait déjà été acceptée.')

  // La relecture du premier geste aboutit ensuite : elle ne remplace pas le dernier.
  await wait(10_000)
  expect(within(card).getByText('Acceptée : nouvelle version du programme')).toBeInTheDocument()
  expect(within(card).getByRole('alert')).toHaveTextContent('Cette proposition avait déjà été acceptée.')
  expect(within(card).queryByText('Refusée')).not.toBeInTheDocument()
  expect(db.proposals[0].status).toBe('accepted')
  expect(db.programVersions).toBe(2)
})
