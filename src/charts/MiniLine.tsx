import type { Category } from '../ui/categories'
import { linear } from './scale'

/** Petit format, à côté d'un chiffre ; grand format, sur la largeur d'une tuile de Parcourir. */
const SIZES = {
  petit: { width: 64, height: 28, pad: 3, dot: 2.5 },
  grand: { width: 148, height: 32, pad: 4, dot: 3.5 },
}

/** Petite courbe d'une tuile, décorative : la valeur est écrite à côté. */
export function MiniLine({ values, tone, wide = false }: { values: number[]; tone: Category; wide?: boolean }) {
  const { width: WIDTH, height: HEIGHT, pad: PAD, dot } = SIZES[wide ? 'grand' : 'petit']
  const className = wide ? 'mini mini--courbe mini--large' : 'mini mini--courbe'
  if (values.length === 0) return <svg className={className} data-tone={tone} viewBox={`0 0 ${WIDTH} ${HEIGHT}`} aria-hidden="true" />

  const x = linear([0, values.length - 1], [PAD, WIDTH - PAD])
  const y = linear([Math.min(...values), Math.max(...values)], [HEIGHT - PAD, PAD])
  const d = values.map((value, index) => `${index === 0 ? 'M' : 'L'}${x(index)},${y(value)}`).join(' ')
  const lastIndex = values.length - 1

  return (
    <svg className={className} data-tone={tone} viewBox={`0 0 ${WIDTH} ${HEIGHT}`} aria-hidden="true">
      <path d={values.length === 1 ? `${d} L${x(0)},${y(values[0])}` : d} />
      <circle cx={x(lastIndex)} cy={y(values[lastIndex])} r={dot} />
    </svg>
  )
}
