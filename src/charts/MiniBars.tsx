import type { Category } from '../ui/categories'
import { clamp } from './scale'

/** Petit format, à côté d'un chiffre ; grand format, sur la largeur d'une tuile de Parcourir. */
const SIZES = {
  petit: { width: 64, height: 28, gap: 2 },
  grand: { width: 120, height: 32, gap: 4 },
}
/** Hauteur d'une colonne à zéro. */
const ZERO_STUB = 2

/**
 * Petites colonnes d'une tuile, décoratives : la valeur est écrite à côté. Un jour sans mesure
 * (`null`) laisse un vide à sa place, jamais une colonne à zéro.
 */
export function MiniBars({
  values,
  max,
  tone,
  emphasizeLast = false,
  wide = false,
}: {
  values: (number | null)[]
  max: number
  tone: Category
  emphasizeLast?: boolean
  wide?: boolean
}) {
  const { width: WIDTH, height: HEIGHT, gap: GAP } = SIZES[wide ? 'grand' : 'petit']
  const top = max > 0 ? max : 1
  const width = values.length > 0 ? (WIDTH - GAP * (values.length - 1)) / values.length : 0

  return (
    <svg className={wide ? 'mini mini--large' : 'mini'} data-tone={tone} viewBox={`0 0 ${WIDTH} ${HEIGHT}`} aria-hidden="true">
      {values.map((value, index) => {
        if (value === null) return null
        const height = Math.max(ZERO_STUB, (clamp(value, 0, top) / top) * HEIGHT)
        return (
          <rect
            key={index}
            data-muted={emphasizeLast && index < values.length - 1 ? 'true' : undefined}
            x={index * (width + GAP)}
            y={HEIGHT - height}
            width={width}
            height={height}
            rx={Math.min(wide ? 3 : 2, width / 2)}
          />
        )
      })}
    </svg>
  )
}
