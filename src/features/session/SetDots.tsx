import { Icon } from '../../ui/Icon'
import type { SessionSet } from './types'

type Props = {
  /** Séries de l'exercice, dans l'ordre de leur numéro. */
  sets: SessionSet[]
  target: number
  /** Toucher une série faite (sa correction arrive avec la feuille « Série N »). */
  onSelect?: (set: SessionSet) => void
}

/** Séries en pastilles : faite (pleine, cochée), en cours (cerclée), à venir (grise), non synchronisée (alerte). */
export function SetDots({ sets, target, onSelect }: Props) {
  const next = sets.length + 1
  const numbers = Array.from({ length: Math.max(target, next) }, (_, index) => index + 1)

  return (
    <div className="series">
      <ul className="series__pastilles" aria-label="Séries">
        {numbers.map((number) => {
          const set = sets[number - 1]
          if (set) {
            const failed = set.sync === 'failed'
            return (
              <li key={number}>
                <button
                  type="button"
                  className={failed ? 'serie serie--attente' : 'serie serie--faite'}
                  aria-label={`Série ${number}, ${failed ? 'non synchronisée' : 'faite'}`}
                  onClick={() => onSelect?.(set)}
                >
                  <Icon name={failed ? 'attention' : 'coche'} size={16} />
                </button>
              </li>
            )
          }
          const current = number === next
          return (
            <li
              key={number}
              className={current ? 'serie serie--en-cours' : 'serie serie--a-venir'}
              aria-label={`Série ${number}, ${current ? 'en cours' : 'à venir'}`}
            >
              <span aria-hidden="true">{number}</span>
            </li>
          )
        })}
      </ul>
      <strong className="series__compte">{next <= target ? `Série ${next} sur ${target}` : `Série ${next}, en plus`}</strong>
    </div>
  )
}
