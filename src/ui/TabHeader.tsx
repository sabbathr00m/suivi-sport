import { Icon } from './Icon'

type Props = {
  /** Grand titre de l'onglet (Parcourir, Bilan) ; Aujourd'hui a son titre-phrase à la place. */
  title?: string
  /** Sur-titre de date, « Lundi 30 novembre ». */
  dateLabel?: string
  subtitle?: string
  onAssistant?: () => void
  onProfile(): void
}

/** En-tête d'un onglet : titre ou date à gauche, assistant et profil à droite. */
export function TabHeader({ title, dateLabel, subtitle, onAssistant, onProfile }: Props) {
  return (
    <header className="entete-onglet">
      <div className="entete-onglet__textes">
        {dateLabel && <p className="entete-onglet__date">{dateLabel}</p>}
        {title && <h1 className="grand-titre">{title}</h1>}
        {subtitle && <p className="texte-secondaire">{subtitle}</p>}
      </div>
      <div className="entete-onglet__actions">
        {onAssistant && (
          <button type="button" className="bouton-rond" aria-label="Assistant" onClick={onAssistant}>
            <Icon name="assistant" size={22} />
          </button>
        )}
        <button type="button" className="bouton-rond" aria-label="Profil" onClick={onProfile}>
          <Icon name="profil" size={22} />
        </button>
      </div>
    </header>
  )
}
