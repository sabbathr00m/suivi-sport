import type { ReactNode } from 'react'
import type { Tone } from './categories'
import { Icon, type IconName } from './Icon'
import { IconBadge } from './IconBadge'

type CardProps = { children: ReactNode; label?: string; className?: string; id?: string }

/** Une carte : un objet à part entière de la page, arrondi sur le fond de carte. */
export function Card({ children, label, className, id }: CardProps) {
  return (
    <section id={id} className={className ? `carte ${className}` : 'carte'} aria-label={label}>
      {children}
    </section>
  )
}

type HeaderProps = {
  icon: IconName
  tone: Tone
  title: string
  detail?: string
  onOpen?: () => void
}

/** En-tête de carte : icône, titre, et à droite un détail qui mène, s'il le faut, à la page de détail. */
export function CardHeader({ icon, tone, title, detail, onOpen }: HeaderProps) {
  return (
    <div className="carte__entete">
      <div className="carte__titre">
        <IconBadge icon={icon} tone={tone} />
        <h2>{title}</h2>
      </div>
      {onOpen ? (
        <button type="button" className="carte__detail" aria-label={`Voir le détail : ${title}`} onClick={onOpen}>
          {detail && <span>{detail}</span>}
          <Icon name="chevron" size={16} />
        </button>
      ) : (
        detail && <span className="carte__detail">{detail}</span>
      )}
    </div>
  )
}
