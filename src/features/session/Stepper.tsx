import { useState, type FormEvent } from 'react'
import { parseDecimal } from '../../lib/format'
import { Icon } from '../../ui/Icon'

type Props = {
  /** Nom des boutons et du champ : « la charge » donne « Augmenter la charge ». */
  label: string
  /** Nom court de la valeur, lu avec elle : « Charge : 82,5 kg ». */
  title: string
  value: number | null
  unit: string
  step: number
  /**
   * Valeur voisine dans le sens `direction`, à la place de ± `step` : les charges possibles d'un
   * haltère réglable. `null` : la valeur ne bouge pas.
   */
  next?: (value: number | null, direction: 1 | -1) => number | null
  onChange(value: number | null): void
  inputMode: 'decimal' | 'numeric'
  format(value: number): string
  /** « par pas de 2,5 kg ». */
  hint: string
}

const round = (value: number) => Math.round(value * 100) / 100

/**
 * Réglage du mode séance (conception, §8.3) : − et + par pas, et la valeur qui, touchée,
 * ouvre le clavier numérique pour une saisie directe.
 */
export function Stepper({ label, title, value, unit, step, next, onChange, inputMode, format, hint }: Props) {
  const [editing, setEditing] = useState(false)
  const [text, setText] = useState('')
  const display = value === null ? '—' : format(value)

  function move(direction: 1 | -1) {
    if (next) {
      const neighbour = next(value, direction)
      if (neighbour !== null) onChange(neighbour)
      return
    }
    if (value === null) onChange(step)
    else onChange(direction === 1 ? round(value + step) : Math.max(step, round(value - step)))
  }

  function commit(event?: FormEvent) {
    event?.preventDefault()
    const trimmed = text.trim()
    const parsed = parseDecimal(trimmed)
    // Rien de lisible : pas de valeur, jamais « NaN » à l'écran ; la validation le dira.
    onChange(trimmed === '' || Number.isNaN(parsed) ? null : parsed)
    setEditing(false)
  }

  return (
    <div className="reglage">
      <button
        type="button"
        className="reglage__bouton"
        aria-label={`Diminuer ${label}`}
        onClick={() => move(-1)}
      >
        <Icon name="moins" size={26} />
      </button>
      <div className="reglage__centre">
        {editing ? (
          <form onSubmit={commit}>
            <input
              className="reglage__champ"
              aria-label={label}
              type="text"
              inputMode={inputMode}
              autoComplete="off"
              enterKeyHint="done"
              // eslint-disable-next-line jsx-a11y/no-autofocus -- le champ s'ouvre parce qu'on vient de toucher la valeur
              autoFocus
              value={text}
              onChange={(event) => setText(event.target.value)}
              onBlur={() => commit()}
            />
          </form>
        ) : (
          <button
            type="button"
            className="reglage__valeur"
            aria-label={`${title} : ${display}${value === null ? '' : ` ${unit}`}`}
            onClick={() => {
              setText(value === null ? '' : format(value))
              setEditing(true)
            }}
          >
            <span className="reglage__nombre">{display}</span>
            {value !== null && <span className="reglage__unite">{unit}</span>}
          </button>
        )}
        <span className="reglage__pas">{hint}</span>
      </div>
      <button
        type="button"
        className="reglage__bouton"
        aria-label={`Augmenter ${label}`}
        onClick={() => move(1)}
      >
        <Icon name="plus" size={26} />
      </button>
    </div>
  )
}
