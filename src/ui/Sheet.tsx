import { useEffect, useId, useRef, useState, type PointerEvent, type ReactNode } from 'react'
import { Icon } from './Icon'

type Props = {
  title: string
  /** Ligne sous le titre : la date de la mesure, ou le chiffre expliqué. */
  subtitle?: string
  onClose(): void
  children: ReactNode
  /** Zone du bas (bouton principal), qui reste visible au-dessus du clavier. */
  footer?: ReactNode
  /**
   * Où va le focus à l'ouverture : le premier élément focalisable (par défaut), ou le panneau
   * lui-même, nommé par le titre, pour une feuille qui se lit avant d'agir (explication d'un
   * chiffre, 11/12/2026).
   */
  initialFocus?: 'first' | 'panel'
}

/** Glissement vers le bas, en pixels, au-delà duquel la feuille se ferme. */
const CLOSE_DRAG_PX = 80

const FOCUSABLE = 'input, select, textarea, button:not([data-fermer]), a[href], [tabindex]:not([tabindex="-1"])'

// Feuilles ouvertes, toutes confondues : la page reste figée tant qu'il en reste une, quel que soit
// l'ordre de fermeture. Une feuille peut revenir sous une autre restée ouverte (le profil sous
// l'assistant, au retour du mode séance) : rendre à chacune la valeur vue à son ouverture laisserait
// la page figée une fois toutes fermées.
let openSheets = 0
let pageOverflow = ''

/**
 * Feuille posée par-dessus l'écran (conception, §7.3 et §10) : poignée et glissement vers le bas,
 * Échap, focus placé dans la feuille puis rendu à son déclencheur, page du dessous figée, et
 * contenu calé au-dessus du clavier grâce à `--clavier`.
 */
export function Sheet({ title, subtitle, onClose, children, footer, initialFocus = 'first' }: Props) {
  const titleId = useId()
  const panelRef = useRef<HTMLDivElement>(null)
  const dragStart = useRef<number | null>(null)
  const [drag, setDrag] = useState(0)
  const close = useRef(onClose)
  useEffect(() => {
    close.current = onClose
  })
  // Le focus initial ne se place qu'à l'ouverture : la valeur du premier rendu suffit.
  const focusPanel = useRef(initialFocus === 'panel')

  useEffect(() => {
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null
    const panel = panelRef.current
    const target = focusPanel.current ? panel : (panel?.querySelector<HTMLElement>(FOCUSABLE) ?? panel)
    target?.focus()

    if (openSheets++ === 0) {
      pageOverflow = document.body.style.overflow
      document.body.style.overflow = 'hidden'
    }

    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') close.current()
    }
    document.addEventListener('keydown', onKey)

    const viewport = window.visualViewport
    const updateKeyboard = () => {
      if (!viewport || !panel) return
      const hidden = Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop)
      panel.style.setProperty('--clavier', `${hidden}px`)
    }
    updateKeyboard()
    viewport?.addEventListener('resize', updateKeyboard)
    viewport?.addEventListener('scroll', updateKeyboard)

    return () => {
      document.removeEventListener('keydown', onKey)
      viewport?.removeEventListener('resize', updateKeyboard)
      viewport?.removeEventListener('scroll', updateKeyboard)
      if (--openSheets === 0) document.body.style.overflow = pageOverflow
      previous?.focus()
    }
  }, [])

  function onPointerDown(event: PointerEvent<HTMLDivElement>) {
    dragStart.current = event.clientY
    event.currentTarget.setPointerCapture?.(event.pointerId)
  }

  function onPointerMove(event: PointerEvent<HTMLDivElement>) {
    if (dragStart.current === null) return
    setDrag(Math.max(0, event.clientY - dragStart.current))
  }

  function onPointerEnd() {
    if (dragStart.current === null) return
    dragStart.current = null
    if (drag > CLOSE_DRAG_PX) close.current()
    else setDrag(0)
  }

  return (
    <div
      className="feuille"
      role="presentation"
      onClick={(event) => {
        if (event.target === event.currentTarget) close.current()
      }}
    >
      <div
        ref={panelRef}
        className="feuille__panneau"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        style={drag ? { transform: `translateY(${drag}px)` } : undefined}
      >
        <div
          className="feuille__poignee"
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerEnd}
          onPointerCancel={onPointerEnd}
        >
          <span aria-hidden="true" />
        </div>
        <div className="feuille__entete">
          <div className="feuille__titres">
            <h2 id={titleId}>{title}</h2>
            {subtitle && <p className="feuille__sous-titre">{subtitle}</p>}
          </div>
          <button type="button" className="bouton-rond feuille__fermer" data-fermer aria-label="Fermer" onClick={() => close.current()}>
            <Icon name="fermer" size={20} />
          </button>
        </div>
        <div className="feuille__contenu">{children}</div>
        {footer && <div className="feuille__pied">{footer}</div>}
      </div>
    </div>
  )
}
