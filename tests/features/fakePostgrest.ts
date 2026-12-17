import { createClient } from '@supabase/supabase-js'

/** Lignes renvoyées au plus par une réponse de PostgREST : le réglage par défaut de Supabase. */
export const MAX_ROWS = 1000

type Row = Record<string, unknown>

function compare(a: unknown, b: unknown): number {
  const left = String(a)
  const right = String(b)
  return left < right ? -1 : left > right ? 1 : 0
}

/**
 * Faux PostgREST, au niveau du réseau : le client Supabase est le vrai, seul `fetch` est
 * remplacé. Comme le vrai, il ne renvoie jamais plus de `MAX_ROWS` lignes, et dans l'ordre
 * d'insertion quand la requête ne demande aucun tri. Les filtres ne sont pas appliqués : un
 * test ne met en base que des lignes qui y répondent.
 */
function fakePostgrest() {
  const tables: Record<string, Row[]> = {}
  const requests: URL[] = []
  /** Tables dont la lecture échoue, comme une panne du serveur. */
  const failing = new Set<string>()
  /**
   * Réponses propres à une requête, filtres compris, pour un test qui doit distinguer deux lectures
   * d'une même table : la première qui répond remplace la table ; tri et bornes s'appliquent ensuite.
   */
  const answers: Array<(url: URL) => Row[] | undefined> = []

  async function fetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
    const url = new URL(input instanceof Request ? input.url : input)
    requests.push(url)
    const table = url.pathname.split('/').at(-1) ?? ''
    if (failing.has(table)) {
      return Response.json({ message: 'Panne simulée', code: 'XX000', details: null, hint: null }, { status: 500 })
    }
    const answered = answers.map((answer) => answer(url)).find((rows) => rows !== undefined)
    let rows = [...(answered ?? tables[table] ?? [])]

    // Tri sur la première colonne demandée ; à égalité, l'ordre d'insertion est gardé.
    const order = url.searchParams.get('order')
    if (order) {
      const [column, direction] = order.split(',')[0].split('.')
      const sign = direction === 'desc' ? -1 : 1
      rows.sort((a, b) => sign * compare(a[column], b[column]))
    }
    // `.range()` envoie `offset` et `limit`.
    const offset = Number(url.searchParams.get('offset') ?? 0)
    const limit = Number(url.searchParams.get('limit') ?? MAX_ROWS)
    rows = rows.slice(offset, offset + Math.min(limit, MAX_ROWS))

    // `.single()` demande un objet, pas un tableau.
    const single = new Headers(init?.headers).get('accept')?.includes('vnd.pgrst.object')
    return Response.json(single ? (rows[0] ?? null) : rows)
  }

  const client = createClient('http://supabase.test', 'cle-publique', {
    global: { fetch },
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  })
  return { client, tables, requests, failing, answers }
}

/** Une base par fichier de test : chaque fichier a ses propres modules. */
export const backend = fakePostgrest()
