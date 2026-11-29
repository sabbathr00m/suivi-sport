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

  async function fetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
    const url = new URL(input instanceof Request ? input.url : input)
    requests.push(url)
    let rows = [...(tables[url.pathname.split('/').at(-1) ?? ''] ?? [])]

    const order = url.searchParams.get('order')
    if (order) {
      const [column, direction] = order.split('.')
      const sign = direction === 'desc' ? -1 : 1
      rows.sort((a, b) => sign * compare(a[column], b[column]))
    }
    const limit = Number(url.searchParams.get('limit') ?? MAX_ROWS)
    rows = rows.slice(0, Math.min(limit, MAX_ROWS))

    // `.single()` demande un objet, pas un tableau.
    const single = new Headers(init?.headers).get('accept')?.includes('vnd.pgrst.object')
    return Response.json(single ? (rows[0] ?? null) : rows)
  }

  const client = createClient('http://supabase.test', 'cle-publique', {
    global: { fetch },
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  })
  return { client, tables, requests }
}

/** Une base par fichier de test : chaque fichier a ses propres modules. */
export const backend = fakePostgrest()
