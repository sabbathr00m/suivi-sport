import { useEffect, useRef } from 'react'

/**
 * Un onglet reste monté sous ses détails et sous les autres onglets : quand il redevient visible,
 * il relit ses données, qu'un détail (un repas, une pesée) a pu changer. Rien à son arrivée.
 */
export function useRefreshOnReturn(visible: boolean, refresh: () => void): void {
  const wasVisible = useRef(visible)

  useEffect(() => {
    if (visible && !wasVisible.current) refresh()
    wasVisible.current = visible
  }, [visible, refresh])
}
