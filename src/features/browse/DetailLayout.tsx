import type { ReactNode } from 'react'
import { BackButton } from '../../ui/BackButton'
import type { Tone } from '../../ui/categories'
import type { IconName } from '../../ui/Icon'
import { IconBadge } from '../../ui/IconBadge'
import { Segmented } from '../../ui/Segmented'

type Props<P extends string> = {
  /** Page précédente, nommée sur le bouton de retour : « ‹ Parcourir ». */
  backLabel: string
  onBack(): void
  icon: IconName
  tone: Tone
  title: string
  /** Périodes proposées, quand il y a de quoi comparer. */
  periods?: { value: P; label: string }[]
  period?: P
  onPeriod?: (period: P) => void
  children: ReactNode
}

/** Page de détail (conception, §8.4) : retour, titre avec l'icône de la catégorie, période. */
export function DetailLayout<P extends string>({
  backLabel,
  onBack,
  icon,
  tone,
  title,
  periods,
  period,
  onPeriod,
  children,
}: Props<P>) {
  return (
    <div className="ecran__contenu detail">
      <div className="detail__retour">
        <BackButton label={backLabel} onClick={onBack} />
      </div>
      <div className="detail__titre">
        <IconBadge icon={icon} tone={tone} size={40} />
        <h1 className="grand-titre">{title}</h1>
      </div>
      {periods && period && onPeriod && (
        <Segmented label="Période" options={periods} value={period} onChange={onPeriod} />
      )}
      {children}
    </div>
  )
}
