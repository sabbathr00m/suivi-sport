import { useContext } from 'react'
import { PrimaryButton } from '../../ui/Button'
import { Sheet } from '../../ui/Sheet'
import { AskCoachContext } from '../chat/askCoachContext'
import { coachDraft, EXPLANATIONS, type StatTopic } from './explanations'

type Props = {
  topic: StatTopic
  shown: string | null
  onClose(): void
}

/**
 * Explication d'un chiffre (item 8, 11/12/2026) : ce que c'est, comment le lire, ce qui le fait
 * bouger, et « Demander au coach », qui ouvre l'assistant de la journée avec la question dans le
 * champ, sans l'envoyer. Le focus va d'abord à la feuille : le texte se lit avant le bouton.
 */
export function ExplainSheet({ topic, shown, onClose }: Props) {
  const ask = useContext(AskCoachContext)
  const { label, what, reading, levers } = EXPLANATIONS[topic]
  const figure = shown?.trim() ?? ''
  // Le chiffre est écrit pour suivre « Titre : » dans la question ; seul en sous-titre, il prend
  // une majuscule, comme les autres sous-titres de l'app.
  const subtitle = figure ? `${figure[0].toUpperCase()}${figure.slice(1)}` : undefined

  return (
    <Sheet
      title={label}
      subtitle={subtitle}
      onClose={onClose}
      initialFocus="panel"
      footer={
        ask ? (
          <PrimaryButton
            onClick={() => {
              // Les deux changements partent du même geste : l'explication se ferme pendant que
              // l'assistant s'ouvre, en un seul rendu.
              onClose()
              ask(coachDraft(topic, shown))
            }}
          >
            Demander au coach
          </PrimaryButton>
        ) : undefined
      }
    >
      <div className="explication">
        <h3 className="carte__surtitre">Ce que c’est</h3>
        <p>{what}</p>
      </div>
      <div className="explication">
        <h3 className="carte__surtitre">Comment le lire</h3>
        <p>{reading}</p>
      </div>
      <div className="explication">
        <h3 className="carte__surtitre">Ce qui le fait bouger</h3>
        <p>{levers}</p>
      </div>
    </Sheet>
  )
}
