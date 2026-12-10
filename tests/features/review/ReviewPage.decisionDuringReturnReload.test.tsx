import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import type { ReviewData } from '../../../src/lib/domain/weeklyReview'

// Retour sur l'onglet Bilan, depuis la carte d'Aujourd'hui, en 4G dans la salle : le Bilan se relit
// (useRefreshOnReturn) sans masquer la page, et Brayan touche « Accepter » aussitôt. La décision passe
// en base, puis la relecture, partie avant elle, remplace la liste par celle qu'elle a lue : la carte
// revient « en attente », avec « Accepter » et « Refuser », alors que la base a gardé l'acceptation.
// Le vrai onglet Bilan et le vrai client Supabase, sur un faux PostgREST (filtres `eq.`, accept_proposal
// exécutée comme la base) ; seules les données de la semaine, plus lentes à lire que les propositions
// (onze lectures en parallèle), et le temps sont simulés.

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
  /** Durée de la lecture des données de la semaine, la plus lente du chargement. */
  weekDataMs: 0,
  /** Temps mis par « Accepter » pour atteindre la base, qui répond aussitôt. */
  acceptMs: 0,
}))

vi.mock('../../../src/lib/supabase', async () => {
  const { createClient } = await import('@supabase/supabase-js')
  type Row = Record<string, unknown>
  const pick = (columns: string[]) => (row: Row) => Object.fromEntries(columns.map((column) => [column, row[column]]))
  // Comme `raise exception` dans la fonction : code P0001, statut 400.
  const refusal = (message: string) =>
    Response.json({ code: 'P0001', message, details: null, hint: null }, { status: 400 })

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
      const representation = new Headers(init?.headers).get('prefer')?.includes('return=representation')
      return representation ? Response.json(touched.map(pick(columns))) : new Response(null, { status: 204 })
    }
    return Response.json(rows.filter(matches).map(pick(columns)))
  }

  async function fetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
    const url = new URL(input instanceof Request ? input.url : String(input))
    if (url.pathname.endsWith('/rpc/accept_proposal') && db.acceptMs > 0) {
      await new Promise((resolve) => setTimeout(resolve, db.acceptMs))
    }
    return execute(url, init?.method ?? 'GET', init)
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
  fetchReviewData: async (today: string) => {
    if (db.weekDataMs > 0) await new Promise((resolve) => setTimeout(resolve, db.weekDataMs))
    return { data: stagnating(today), names: { 'presse-cuisses': 'Presse à cuisses' } }
  },
}))

import { ReviewPage } from '../../../src/features/review/ReviewPage'

// Lundi 21 décembre 2026, 10 h à Paris : le bilan de la semaine est établi, la proposition attend.
const monday = new Date('2026-12-21T09:00:00Z')

beforeEach(() => {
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
  db.weekDataMs = 0
  db.acceptMs = 0
})

afterEach(() => {
  vi.useRealTimers()
})

const wait = (ms: number) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms)
  })

const card = () => screen.getByRole('region', { name: /Presse à cuisses/ })

/** Le Bilan affiché, puis quitté pour Aujourd'hui et retrouvé : la relecture du retour part. */
async function backOnBilan() {
  const view = render(<ReviewPage date={monday} active onOpenProfile={() => {}} onDiscuss={() => {}} />)
  await screen.findByRole('region', { name: /Presse à cuisses/ })
  view.rerender(<ReviewPage date={monday} active={false} onOpenProfile={() => {}} onDiscuss={() => {}} />)
  // En 4G, les données de la semaine mettent une seconde et demie ; les propositions arrivent tout de suite.
  db.weekDataMs = 1_500
  view.rerender(<ReviewPage date={monday} active onOpenProfile={() => {}} onDiscuss={() => {}} />)
  await wait(200)
}

test('retour sur le Bilan, « Accepter » touché pendant la relecture : la carte reste « Acceptée », sans revenir en attente', async () => {
  const user = userEvent.setup({ delay: null })
  await backOnBilan()

  await user.click(within(card()).getByRole('button', { name: 'Accepter' }))
  await wait(100)
  expect(db.proposals[0].status).toBe('accepted')
  expect(within(card()).getByText('Acceptée : nouvelle version du programme')).toBeInTheDocument()

  // La relecture, partie avant le geste, se termine.
  await wait(3_000)
  expect(db.proposals[0].status).toBe('accepted')
  expect(within(card()).queryByRole('button', { name: 'Accepter' })).not.toBeInTheDocument()
  expect(within(card()).getByText('Acceptée : nouvelle version du programme')).toBeInTheDocument()
})

test('retour sur le Bilan pendant l’envoi de « Accepter » : la relecture, partie avant l’enregistrement, ne remet pas la carte en attente', async () => {
  const user = userEvent.setup({ delay: null })
  const view = render(<ReviewPage date={monday} active onOpenProfile={() => {}} onDiscuss={() => {}} />)
  await screen.findByRole('region', { name: /Presse à cuisses/ })
  // Réseau lent : « Accepter » met deux secondes à atteindre la base. Brayan va voir Aujourd'hui et revient.
  db.acceptMs = 2_000
  await user.click(within(card()).getByRole('button', { name: 'Accepter' }))
  view.rerender(<ReviewPage date={monday} active={false} onOpenProfile={() => {}} onDiscuss={() => {}} />)
  await wait(800)
  db.weekDataMs = 3_000
  view.rerender(<ReviewPage date={monday} active onOpenProfile={() => {}} onDiscuss={() => {}} />)

  // La base enregistre l'acceptation et répond pendant la relecture, qui avait lu la proposition en attente.
  await wait(1_500)
  expect(db.proposals[0].status).toBe('accepted')
  expect(within(card()).getByText('Acceptée : nouvelle version du programme')).toBeInTheDocument()

  await wait(3_000)
  expect(within(card()).queryByRole('button', { name: 'Accepter' })).not.toBeInTheDocument()
  expect(within(card()).getByText('Acceptée : nouvelle version du programme')).toBeInTheDocument()
})

test('témoin : une proposition acceptée avant de quitter le Bilan n’est plus à décider au retour', async () => {
  const user = userEvent.setup({ delay: null })
  const view = render(<ReviewPage date={monday} active onOpenProfile={() => {}} onDiscuss={() => {}} />)
  await screen.findByRole('region', { name: /Presse à cuisses/ })
  await user.click(within(card()).getByRole('button', { name: 'Accepter' }))
  await wait(100)
  expect(db.proposals[0].status).toBe('accepted')

  view.rerender(<ReviewPage date={monday} active={false} onOpenProfile={() => {}} onDiscuss={() => {}} />)
  db.weekDataMs = 1_500
  view.rerender(<ReviewPage date={monday} active onOpenProfile={() => {}} onDiscuss={() => {}} />)
  await wait(3_000)
  expect(screen.queryByRole('region', { name: /Presse à cuisses/ })).not.toBeInTheDocument()
  expect(screen.getByText('Aucun ajustement proposé cette semaine.')).toBeInTheDocument()
})
