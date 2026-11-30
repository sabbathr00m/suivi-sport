import { useCallback, useEffect, useRef, useState } from 'react'
import { parseHash, toHash, type Detail, type Route, type Tab } from './routes'

export type Navigation = {
  route: Route
  openTab(tab: Tab): void
  openDetail(detail: Detail): void
  openSession(): void
  back(): void
}

/**
 * Navigation liée à l'adresse et à l'historique : le geste ou le bouton retour du système
 * ramène à la page précédente, et un rechargement garde l'onglet et la page en cours.
 * Changer d'onglet remplace l'entrée courante ; ouvrir un détail ou la séance en ajoute une.
 */
export function useNavigation(): Navigation {
  const [route, setRoute] = useState<Route>(() => parseHash(window.location.hash))
  const current = useRef(route)
  // Entrées ajoutées par l'app : sans elles (après un rechargement), revenir ne quitte pas l'app.
  const pushed = useRef(0)

  useEffect(() => {
    current.current = route
  })

  useEffect(() => {
    const onPop = () => {
      pushed.current = Math.max(0, pushed.current - 1)
      setRoute(parseHash(window.location.hash))
    }
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [])

  const go = useCallback((next: Route, push: boolean) => {
    if (push) {
      window.history.pushState(null, '', toHash(next))
      pushed.current += 1
    } else {
      window.history.replaceState(null, '', toHash(next))
    }
    current.current = next
    setRoute(next)
  }, [])

  const openTab = useCallback((tab: Tab) => go({ tab, detail: null, session: false }, false), [go])
  const openDetail = useCallback(
    (detail: Detail) => go({ tab: current.current.tab, detail, session: false }, true),
    [go],
  )
  const openSession = useCallback(() => go({ tab: 'aujourdhui', detail: null, session: true }, true), [go])
  const back = useCallback(() => {
    if (pushed.current > 0) window.history.back()
    else go({ tab: current.current.tab, detail: null, session: false }, false)
  }, [go])

  return { route, openTab, openDetail, openSession, back }
}
