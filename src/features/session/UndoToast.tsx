import { useEffect } from 'react'
import { Icon } from '../../ui/Icon'

/** Durée d'affichage du bandeau, en millisecondes. */
export const UNDO_DELAY_MS = 6000

type Props = {
  /** « Série 3 enregistrée · 82,5 kg × 10 ». */
  text: string
  onUndo(): void
  onDismiss(): void
}

/**
 * Bandeau d'après validation (conception, §8.3) : il annonce la série à VoiceOver et propose
 * de l'annuler pendant quelques secondes. `onDismiss` doit rester le même d'un rendu à l'autre.
 */
export function UndoToast({ text, onUndo, onDismiss }: Props) {
  useEffect(() => {
    const timer = setTimeout(onDismiss, UNDO_DELAY_MS)
    return () => clearTimeout(timer)
  }, [onDismiss])

  return (
    <div className="bandeau" role="status">
      <span className="bandeau__texte">{text}</span>
      <button type="button" className="bandeau__annuler" onClick={onUndo}>
        <Icon name="annuler" size={16} />
        Annuler
      </button>
    </div>
  )
}
