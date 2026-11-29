import { useId, useState, type FormEvent } from 'react'
import type { ChatAction, ChatContext } from './types'
import { useChat } from './useChat'

type Props = {
  context: ChatContext
  title: string
  onClose(): void
}

const ACTION_LABELS: Record<ChatAction['type'], string> = {
  declare_missed_session: 'Marquer la séance comme manquée',
  declare_deviation: 'Déclarer un écart aujourd’hui',
}

/** Panneau de chat contextuel, ouvert par-dessus l'écran en cours. */
export function ChatPanel({ context, title, onClose }: Props) {
  const { exercise, messages, pending, error, send, confirm } = useChat(context)
  const [draft, setDraft] = useState('')
  const titleId = useId()

  function handleSubmit(event: FormEvent) {
    event.preventDefault()
    const text = draft.trim()
    if (!text || pending) return
    setDraft('')
    void send(text)
  }

  const alternatives = exercise?.alternatives ?? []

  return (
    <div className="sheet" role="dialog" aria-modal="true" aria-labelledby={titleId}>
      <div className="sheet__panel stack">
        <div className="row row--between">
          <h2 id={titleId}>{title}</h2>
          <button type="button" className="button button--ghost" onClick={onClose}>
            Fermer
          </button>
        </div>

        {alternatives.length > 0 && (
          <p className="muted">
            Remplaçants du catalogue :{' '}
            {alternatives
              .map((option) => `${option.name} (${option.equipment.toLowerCase()})`)
              .join(' · ')}
          </p>
        )}

        {messages.length === 0 && (
          <p className="muted">
            {context.kind === 'proposal'
              ? 'Posez vos questions sur cette proposition, puis décidez dans le bilan.'
              : 'Machine prise, séance manquée, écart au repas : dites-le ici.'}
          </p>
        )}

        {messages.length > 0 && (
          <ol className="chat">
            {messages.map((message) => (
              <li key={message.id} className={`chat__message chat__message--${message.role}`}>
                <p>{message.content}</p>
                {message.replacement && (
                  <p className="tag">Remplaçant : {message.replacement.name}</p>
                )}
                {message.action && (
                  <ActionControl action={message.action} onConfirm={() => void confirm(message.id)} />
                )}
              </li>
            ))}
          </ol>
        )}

        {pending && (
          <p className="muted" role="status">
            L’assistant répond…
          </p>
        )}
        {error && (
          <p role="alert" className="notice notice--error">
            {error}
          </p>
        )}

        <form className="row" onSubmit={handleSubmit} noValidate>
          <label className="field">
            <span className="visually-hidden">Message</span>
            <input
              type="text"
              autoComplete="off"
              enterKeyHint="send"
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
            />
          </label>
          <button type="submit" className="button" disabled={pending}>
            Envoyer
          </button>
        </form>
      </div>
    </div>
  )
}

function ActionControl({ action, onConfirm }: { action: ChatAction; onConfirm(): void }) {
  if (action.status === 'done') return <p className="muted">C’est noté.</p>

  return (
    <div className="stack">
      {action.status === 'failed' && (
        <p className="notice notice--warn">L’enregistrement a échoué. Réessayez.</p>
      )}
      <button
        type="button"
        className="button button--ghost"
        disabled={action.status === 'saving'}
        onClick={onConfirm}
      >
        {ACTION_LABELS[action.type]}
      </button>
    </div>
  )
}
