/** Onglets de l'app (conception, §8.1). */
export type Tab = 'aujourdhui' | 'parcourir' | 'bilan'

/** Pages de détail, empilées dans leur onglet. */
export type Detail = 'entrainement' | 'corps' | 'proteines' | 'sommeil' | 'activite' | 'coeur'

/** Où l'on est : un onglet, éventuellement une page de détail, ou le mode séance plein écran. */
export type Route = { tab: Tab; detail: Detail | null; session: boolean }

export const DEFAULT_ROUTE: Route = { tab: 'aujourdhui', detail: null, session: false }

const TABS: readonly string[] = ['aujourdhui', 'parcourir', 'bilan']
const DETAILS: readonly string[] = ['entrainement', 'corps', 'proteines', 'sommeil', 'activite', 'coeur']

/** `#aujourdhui`, `#parcourir/sommeil`, `#seance`… ; une adresse inconnue ramène à Aujourd'hui. */
export function parseHash(hash: string): Route {
  const [first, second, ...rest] = hash.replace(/^#/, '').split('/')
  if (first === 'seance' && second === undefined) return { tab: 'aujourdhui', detail: null, session: true }
  if (!TABS.includes(first) || rest.length > 0) return DEFAULT_ROUTE
  const tab = first as Tab
  if (second === undefined) return { tab, detail: null, session: false }
  if (!DETAILS.includes(second)) return DEFAULT_ROUTE
  return { tab, detail: second as Detail, session: false }
}

export function toHash(route: Route): string {
  if (route.session) return '#seance'
  return route.detail ? `#${route.tab}/${route.detail}` : `#${route.tab}`
}
