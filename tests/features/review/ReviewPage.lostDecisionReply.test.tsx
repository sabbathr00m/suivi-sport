import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import type { ReviewData } from '../../../src/lib/domain/weeklyReview'

// Une décision du Bilan dont la réponse se perd (relecture finale du 05/12, BILAN-1) : l'iPhone
// verrouillé juste après le geste, ou le réseau de la salle coupé. L'acceptation ou le refus passe en
// base, mais le téléphone n'en sait rien. La carte montre ce que la base a gardé : jamais « Refusée »
// sur une proposition acceptée, et pas d'erreur quand la décision voulue est passée. Le vrai onglet
// Bilan et le vrai client Supabase ; seul `fetch` est remplacé, par un faux PostgREST qui applique les
// filtres `eq.` et exécute accept_proposal comme la base. Seules les données de la semaine sont
// simulées à part.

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
  /** Réseau coupé : aucune requête n'aboutit. */
  offline: false,
  /**
   * La prochaine écriture passe en base, puis sa réponse se perd : seule la réponse (`reply`), ou
   * la connexion, qui reste coupée ensuite (`connection`).
   */
  dropNext: null as null | 'reply' | 'connection',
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
    if (db.offline) throw new TypeError('Load failed')
    const response = execute(url, method, init)
    if (method !== 'GET' && db.dropNext) {
      // La transaction est validée ; la réponse ne revient pas jusqu'au téléphone.
      db.offline = db.dropNext === 'connection'
      db.dropNext = null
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
  db.offline = false
  db.dropNext = null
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

/**
 * Attend que la carte ait fini d'enregistrer. Une lecture qui échoue, le client Supabase la retente
 * trois fois, après 1, 2 puis 4 s : le temps passe d'une seconde à la fois.
 */
async function decisionDone(card: HTMLElement) {
  for (let second = 0; second < 20 && saving(card); second++) {
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1_000)
    })
  }
  expect(saving(card)).toBe(false)
}

test('« Accepter » dont la réponse se perd, puis « Refuser » : la carte montre l’acceptation gardée par la base, jamais « Refusée »', async () => {
  const user = userEvent.setup({ delay: null })
  const card = await proposalCard()

  // « Accepter », et le réseau coupe aussitôt : la nouvelle version du programme est créée en base,
  // la réponse se perd, et la relecture de la décision échoue aussi.
  db.dropNext = 'connection'
  await user.click(within(card).getByRole('button', { name: 'Accepter' }))
  await decisionDone(card)
  expect(within(card).getByRole('alert')).toHaveTextContent('La décision n’a pas été enregistrée.')
  expect(db.proposals[0].status).toBe('accepted')
  expect(db.programVersions).toBe(2)

  // Le réseau revient. La carte disant que rien n'a été enregistré, il se ravise : « Refuser ».
  db.offline = false
  await user.click(within(card).getByRole('button', { name: 'Refuser' }))
  await decisionDone(card)

  expect(within(card).queryByText('Refusée')).not.toBeInTheDocument()
  expect(within(card).getByText('Acceptée : nouvelle version du programme')).toBeInTheDocument()
  expect(within(card).getByRole('alert')).toHaveTextContent('Cette proposition avait déjà été acceptée.')
  expect(db.proposals[0].status).toBe('accepted')
  expect(db.programVersions).toBe(2)
})

test('« Accepter » dont la réponse se perd, touché de nouveau : « Acceptée », sans erreur', async () => {
  const user = userEvent.setup({ delay: null })
  const card = await proposalCard()

  db.dropNext = 'connection'
  await user.click(within(card).getByRole('button', { name: 'Accepter' }))
  await decisionDone(card)
  expect(within(card).getByRole('alert')).toHaveTextContent('La décision n’a pas été enregistrée.')

  // Le réseau revient ; il touche « Accepter » de nouveau. La base refuse une seconde décision
  // (P0001) : la carte dit celle qu'elle a gardée.
  db.offline = false
  await user.click(within(card).getByRole('button', { name: 'Accepter' }))
  await decisionDone(card)

  expect(within(card).getByText('Acceptée : nouvelle version du programme')).toBeInTheDocument()
  expect(within(card).queryByRole('alert')).not.toBeInTheDocument()
  expect(db.programVersions).toBe(2)
})

test('témoin : un refus dont la réponse se perd, refait, reste « Refusée »', async () => {
  const user = userEvent.setup({ delay: null })
  const card = await proposalCard()

  db.dropNext = 'connection'
  await user.click(within(card).getByRole('button', { name: 'Refuser' }))
  await decisionDone(card)
  expect(within(card).getByRole('alert')).toHaveTextContent('La décision n’a pas été enregistrée.')
  expect(db.proposals[0].status).toBe('rejected')

  // Le réseau revient ; le second refus ne touche plus aucune ligne, la base dit « refusée ».
  db.offline = false
  await user.click(within(card).getByRole('button', { name: 'Refuser' }))
  await decisionDone(card)

  expect(within(card).getByText('Refusée')).toBeInTheDocument()
  expect(within(card).queryByRole('alert')).not.toBeInTheDocument()
  expect(db.proposals[0].status).toBe('rejected')
  expect(db.programVersions).toBe(1)
})

test.each([
  ['Accepter', 'Acceptée : nouvelle version du programme', 'accepted', 2],
  ['Refuser', 'Refusée', 'rejected', 1],
] as const)(
  '« %s » dont seule la réponse se perd : la carte montre aussitôt la décision passée en base',
  async (button, shown, status, programVersions) => {
    const user = userEvent.setup({ delay: null })
    const card = await proposalCard()

    // iPhone verrouillé juste après le geste : la décision passe, sa réponse se perd ; au
    // déverrouillage, le réseau répond de nouveau.
    db.dropNext = 'reply'
    await user.click(within(card).getByRole('button', { name: button }))
    await decisionDone(card)

    expect(within(card).getByText(shown)).toBeInTheDocument()
    expect(within(card).queryByRole('alert')).not.toBeInTheDocument()
    expect(db.proposals[0].status).toBe(status)
    expect(db.programVersions).toBe(programVersions)
  },
)
