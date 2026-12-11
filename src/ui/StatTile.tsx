import type { ReactNode } from 'react'
import type { Category } from './categories'
import { Icon, type IconName } from './Icon'

type Props = {
  icon: IconName
  tone: Category
  label: string
  value: string
  unit?: string
  sub?: string
  /** Un signal concerne ce chiffre : icône d'attention nommée, jamais la couleur seule. */
  warning?: boolean
  /** Tuile sur toute la largeur (VO2 max du Bilan) : le chiffre à droite. */
  wide?: boolean
  /** Bouton d'information posé après le libellé (explication d'un chiffre, 11/12/2026). */
  info?: ReactNode
}

/** Tuile de chiffre : libellé, valeur, précision (écart, habitude, période). VoiceOver la lit d'un bloc. */
export function StatTile({ icon, tone, label, value, unit, sub, warning, wide, info }: Props) {
  return (
    <div className={`tuile tuile--${tone}${wide ? ' tuile--large' : ''}`} role="group" aria-label={label}>
      <div className="tuile__entete">
        <span className="tuile__libelle">
          <span className="tuile__icone">
            <Icon name={icon} size={16} />
          </span>
          {label}
          {info}
        </span>
        {warning && (
          <span className="tuile__alerte">
            <Icon name="attention" size={16} label="À surveiller" />
          </span>
        )}
      </div>
      <p className="tuile__valeur">
        <span className="chiffre">{value}</span>
        {unit && <span className="tuile__unite">{unit}</span>}
      </p>
      {sub && <p className="tuile__sous">{sub}</p>}
    </div>
  )
}
