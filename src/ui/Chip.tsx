import type { Tone } from './categories'
import { Icon, type IconName } from './Icon'

type Props = {
  icon: IconName
  tone: Tone | 'bon' | 'attention'
  label: string
  value: string
  onClick?: () => void
}

/** Pastille du haut d'Aujourd'hui : icône colorée, libellé gris, valeur en gras. */
export function Chip({ icon, tone, label, value, onClick }: Props) {
  return (
    <button type="button" className={`pastille pastille--${tone}`} aria-label={`${label} : ${value}`} onClick={onClick}>
      <span className="pastille__icone">
        <Icon name={icon} size={22} />
      </span>
      <span className="pastille__textes">
        <span className="pastille__libelle">{label}</span>
        <span className="pastille__valeur">{value}</span>
      </span>
    </button>
  )
}
