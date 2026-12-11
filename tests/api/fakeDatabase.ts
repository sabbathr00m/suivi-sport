import { createClient } from '@supabase/supabase-js'

/** Lignes renvoyées au plus par une réponse de PostgREST : le réglage par défaut de Supabase. */
const MAX_ROWS = 1000

type Row = Record<string, unknown>

function compare(a: unknown, b: unknown): number {
  const left = String(a)
  const right = String(b)
  return left < right ? -1 : left > right ? 1 : 0
}

/**
 * Faux PostgREST pour les fonctions serveur, au niveau du réseau : le client Supabase est le
 * vrai, seul son `fetch` est remplacé. Comme celui des tests d'écran (tests/features), il trie,
 * limite et renvoie un objet pour `.single()`, mais n'applique pas les filtres : un test ne met
 * en base que des lignes qui y répondent, et lit les filtres envoyés dans `requests`. Une table
 * peut être mise en panne.
 */
export function fakeDatabase() {
  const tables: Record<string, Row[]> = {}
  const failing = new Set<string>()
  const requests: URL[] = []

  async function fetch(input: string | URL | Request, init?: RequestInit): Promise<Response> {
    const url = new URL(input instanceof Request ? input.url : input)
    requests.push(url)
    const table = url.pathname.split('/').at(-1) ?? ''
    if (failing.has(table)) {
      return Response.json({ message: 'Panne simulée', code: 'XX000', details: null, hint: null }, { status: 500 })
    }
    let rows = [...(tables[table] ?? [])]

    const order = url.searchParams.get('order')
    if (order) {
      const [column, direction] = order.split(',')[0].split('.')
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

  /** Remplace tout le contenu de la base, pannes et requêtes enregistrées comprises. */
  function seed(content: Record<string, Row[]>) {
    for (const key of Object.keys(tables)) delete tables[key]
    failing.clear()
    requests.length = 0
    Object.assign(tables, content)
  }

  return { client, seed, failing, requests }
}
