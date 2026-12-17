import { useState, type FormEvent } from 'react'
import { Sheet } from '../../ui/Sheet'
import { replyBlocks } from './replyBlocks'
import type { ChatAction, ChatContext } from './types'
import { useChat } from './useChat'

type Props = {
  context: ChatContext
  title: string
  onClose(): void
}

/** Amorces proposées avant le premier message, dans le contexte d'une séance (conception, §8.3). */
// Plus aucun jour n'est prévu (séance suivante, 30/11) : pas d'amorce « Séance manquée ». À la
// maison (lot 2), plus de machine prise : un exercice se remplace quand il gêne ou que le matériel manque.
export const QUICK_PROMPTS = ['Remplacer cet exercice', 'Écart au repas'] as const

const ACTION_LABELS: Record<ChatAction['type'], string> = {
  declare_deviation: 'Déclarer un écart aujourd’hui',
}

/**
 * L'assistant, dans une feuille : remplaçants du catalogue et amorces à toucher, conversation,
 * champ de saisie. La logique de `useChat`, ses confirmations et ses garde-fous ne changent pas.
 */
export function ChatPanel({ context, title, onClose }: Props) {
  const { exercise, messages, pending, error, send, confirm } = useChat(context)
  // Question proposée par « Demander au coach » : elle attend dans le champ, rien ne part sans
  // « Envoyer ». Le panneau est remonté par sa clé à chaque nouvelle question, l'état initial suffit.
  const proposed = context.kind === 'session' ? (context.draft ?? '') : ''
  const [draft, setDraft] = useState(proposed)

  function submit(text: string) {
    const trimmed = text.trim()
    if (!trimmed || pending) return
    void send(trimmed)
  }

  function handleSubmit(event: FormEvent) {
    event.preventDefault()
    if (!draft.trim() || pending) return
    const text = draft
    setDraft('')
    submit(text)
  }

  const alternatives = exercise?.alternatives ?? []
  // Une question proposée remplace les amorces.
  const showPrompts = context.kind === 'session' && messages.length === 0 && proposed === ''
  // « Remplacer cet exercice » n'a de sens qu'avec un exercice ouvert.
  const prompts = QUICK_PROMPTS.filter(
    (prompt) => prompt !== 'Remplacer cet exercice' || (context.kind === 'session' && context.exerciseId !== null),
  )

  return (
    <Sheet
      title={title}
      onClose={onClose}
      footer={
        <form className="assistant__saisie" onSubmit={handleSubmit} noValidate>
          <input
            className="assistant__champ"
            type="text"
            aria-label="Message"
            placeholder="Écrivez ou choisissez…"
            autoComplete="off"
            enterKeyHint="send"
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
          />
          <button type="submit" className="assistant__envoyer" disabled={pending}>
            Envoyer
          </button>
        </form>
      }
    >
      {alternatives.length > 0 && (
        <div className="assistant__groupe">
          <p className="assistant__libelle">Remplaçants du catalogue</p>
          <ul className="assistant__choix">
            {alternatives.map((option) => (
              <li key={option.slug}>
                <button
                  type="button"
                  className="choix"
                  disabled={pending}
                  onClick={() => submit(`Remplacer par ${option.name}`)}
                >
                  {option.name} ({option.equipment.toLowerCase()})
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      {showPrompts && (
        <ul className="assistant__choix">
          {prompts.map((prompt) => (
            <li key={prompt}>
              <button type="button" className="choix" disabled={pending} onClick={() => submit(prompt)}>
                {prompt}
              </button>
            </li>
          ))}
        </ul>
      )}

      {/* Le champ ne montre qu'une ligne : la question proposée se relit ici en entier. */}
      {messages.length === 0 && proposed !== '' && (
        <p className="texte-secondaire">
          Question proposée : « {proposed} » Modifiez-la dans le champ si besoin, puis envoyez-la.
        </p>
      )}

      {/* En séance, les amorces disent déjà de quoi parler. */}
      {messages.length === 0 && context.kind === 'proposal' && (
        <p className="texte-secondaire">Posez vos questions sur cette proposition, puis décidez dans le bilan.</p>
      )}

      {messages.length > 0 && (
        <ol className="discussion">
          {messages.map((message) => (
            <li key={message.id} className={`message message--${message.role}`}>
              {message.role === 'assistant' ? <ReplyText text={message.content} /> : <p>{message.content}</p>}
              {message.replacement && <p className="message__note">Remplaçant : {message.replacement.name}</p>}
              {message.action && <ActionControl action={message.action} onConfirm={() => void confirm(message.id)} />}
            </li>
          ))}
        </ol>
      )}

      {pending && (
        <p className="texte-secondaire" role="status">
          L’assistant répond…
        </p>
      )}
      {error && (
        <p role="alert" className="avis">
          {error}
        </p>
      )}
    </Sheet>
  )
}

/** Réponse de l'assistant : ses paragraphes et ses listes (menu, courses, étapes), en vraies listes. */
function ReplyText({ text }: { text: string }) {
  return (
    <>
      {replyBlocks(text).map((block, index) => {
        if (block.kind === 'paragraph') return <p key={index}>{block.text}</p>
        const items = block.items.map((item, position) => <li key={position}>{item}</li>)
        return block.ordered ? (
          <ol key={index} className="message__liste message__liste--etapes">
            {items}
          </ol>
        ) : (
          <ul key={index} className="message__liste">
            {items}
          </ul>
        )
      })}
    </>
  )
}

function ActionControl({ action, onConfirm }: { action: ChatAction; onConfirm(): void }) {
  if (action.status === 'done') return <p className="message__note">C’est noté.</p>

  return (
    <div className="message__action">
      {action.status === 'failed' && <p className="message__note">L’enregistrement a échoué. Réessayez.</p>}
      <button type="button" className="choix" disabled={action.status === 'saving'} onClick={onConfirm}>
        {ACTION_LABELS[action.type]}
      </button>
    </div>
  )
}
