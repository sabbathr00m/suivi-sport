import { useContext } from 'react'
import { Icon } from '../../ui/Icon'
import { ExplainContext } from './explainContext'
import { EXPLANATIONS, type StatTopic } from './explanations'

type Props = {
  topic: StatTopic
  /** Le chiffre tel qu'affiché, seulement quand le coach ne le reçoit pas dans ses données. */
  shown?: string | null
}

/**
 * Petit « i » posé après le titre d'un chiffre (item 8, 11/12/2026) : il ouvre son explication,
 * tenue par la coquille. Hors de l'app (un écran testé seul), rien.
 */
export function ExplainButton({ topic, shown = null }: Props) {
  const explain = useContext(ExplainContext)
  if (!explain) return null
  return (
    <button
      type="button"
      className="bouton-info"
      aria-label={`Comprendre : ${EXPLANATIONS[topic].label}`}
      onClick={() => explain({ topic, shown })}
    >
      <Icon name="info" size={18} />
    </button>
  )
}
