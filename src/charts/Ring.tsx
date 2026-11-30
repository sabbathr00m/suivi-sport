import type { ReactNode } from 'react'
import type { Category } from '../ui/categories'

type Props = {
  value: number
  target: number
  /** Plancher à repérer sur la piste (100 g de protéines), sous la cible. */
  floor?: number
  tone: Category
  size?: number
  /** Ce que lit VoiceOver : « 64 g sur 120 g, plancher 100 g ». */
  label: string
  /** Contenu du centre (le chiffre du jour), déjà dit par `label`. */
  children?: ReactNode
}

/** Part atteinte, de 0 à 1, arrondie au centième. */
function fractionOf(value: number, target: number): number {
  if (!(target > 0)) return 0
  return Math.round(Math.min(Math.max(value / target, 0), 1) * 100) / 100
}

/** Jauge circulaire (conception, §7.4) : piste dans le voile de la catégorie, arc de la part atteinte. */
export function Ring({ value, target, floor, tone, size = 96, label, children }: Props) {
  const fraction = fractionOf(value, target)
  const stroke = Math.round(size / 8)
  const radius = (size - stroke) / 2
  const centre = size / 2
  const circumference = 2 * Math.PI * radius
  const floorShare = floor !== undefined && floor > 0 && floor < target ? floor / target : null
  // Le tour part du haut, dans le sens des aiguilles d'une montre.
  const floorAngle = floorShare === null ? 0 : floorShare * 2 * Math.PI - Math.PI / 2

  return (
    <div
      className="ring"
      data-tone={tone}
      role="img"
      aria-label={label}
      data-fraction={String(fraction)}
      style={{ width: size, height: size }}
    >
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
        <circle className="ring__piste" cx={centre} cy={centre} r={radius} strokeWidth={stroke} />
        {fraction > 0 && (
          <circle
            data-arc
            className="ring__arc"
            cx={centre}
            cy={centre}
            r={radius}
            strokeWidth={stroke}
            strokeDasharray={fraction < 1 ? `${fraction * circumference} ${circumference}` : undefined}
            transform={`rotate(-90 ${centre} ${centre})`}
          />
        )}
        {floorShare !== null && (
          <circle
            data-floor
            className="ring__plancher"
            cx={centre + radius * Math.cos(floorAngle)}
            cy={centre + radius * Math.sin(floorAngle)}
            r={stroke / 2 - 1}
          />
        )}
      </svg>
      {children !== undefined && (
        <div className="ring__centre" aria-hidden="true">
          {children}
        </div>
      )}
    </div>
  )
}
