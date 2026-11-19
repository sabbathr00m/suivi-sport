import { daysBetween } from '../../lib/domain/week'
import type { DayPoint } from '../../lib/domain/weight'
import { formatNumber } from '../../lib/format'

type Props = {
  label: string
  unit: string
  /** Points déjà lissés : le composant les dessine tels quels, sans aucun calcul métier. */
  points: DayPoint[]
}

const WIDTH = 320
const HEIGHT = 160
const PAD = { top: 12, right: 12, bottom: 24, left: 40 }

const shortDay = (day: string) => `${day.slice(8, 10)}/${day.slice(5, 7)}`

export function TrendChart({ label, unit, points }: Props) {
  if (points.length === 0) return null

  const values = points.map((point) => point.value)
  const min = Math.min(...values)
  const max = Math.max(...values)
  // Marge verticale, et une plage non nulle quand toutes les valeurs sont égales.
  const margin = (max - min) * 0.15 || 0.5
  const low = min - margin
  const high = max + margin

  const span = daysBetween(points[0].day, points[points.length - 1].day)
  const innerWidth = WIDTH - PAD.left - PAD.right
  const innerHeight = HEIGHT - PAD.top - PAD.bottom

  const x = (day: string) =>
    span === 0 ? PAD.left + innerWidth / 2 : PAD.left + (daysBetween(points[0].day, day) / span) * innerWidth
  const y = (value: number) => PAD.top + (1 - (value - low) / (high - low)) * innerHeight

  const first = points[0]
  const last = points[points.length - 1]

  return (
    <svg className="chart" viewBox={`0 0 ${WIDTH} ${HEIGHT}`} role="img" aria-label={label}>
      <line className="chart__grid" x1={PAD.left} x2={WIDTH - PAD.right} y1={y(max)} y2={y(max)} />
      <line className="chart__grid" x1={PAD.left} x2={WIDTH - PAD.right} y1={y(min)} y2={y(min)} />
      <text className="chart__label" x={PAD.left - 6} y={y(max) + 4} textAnchor="end">
        {formatNumber(max, 1)}
      </text>
      {max !== min && (
        <text className="chart__label" x={PAD.left - 6} y={y(min) + 4} textAnchor="end">
          {formatNumber(min, 1)}
        </text>
      )}
      <text className="chart__label" x={x(first.day)} y={HEIGHT - 6} textAnchor="middle">
        {shortDay(first.day)}
      </text>
      {span > 0 && (
        <text className="chart__label" x={x(last.day)} y={HEIGHT - 6} textAnchor="end">
          {shortDay(last.day)}
        </text>
      )}

      {points.length > 1 && (
        <polyline
          className="chart__line"
          points={points.map((point) => `${x(point.day)},${y(point.value)}`).join(' ')}
        />
      )}
      {points.map((point) => (
        <circle
          key={point.day}
          className="chart__dot"
          cx={x(point.day)}
          cy={y(point.value)}
          r={points.length === 1 ? 5 : 3}
        >
          <title>{`${shortDay(point.day)} : ${formatNumber(point.value, 1)} ${unit}`}</title>
        </circle>
      ))}
    </svg>
  )
}
