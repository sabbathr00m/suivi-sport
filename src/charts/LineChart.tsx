import { useState, type PointerEvent } from 'react'
import { formatDayMonth, formatNumber } from '../lib/format'
import type { Category } from '../ui/categories'
import { clamp, linear } from './scale'

/** Un jour de la série ; `null` pour un jour sans mesure, qui coupe la courbe. */
export type Point = { day: string; value: number | null }

type Props = {
  points: Point[]
  domain: [number, number]
  ticks: number[]
  tone: Category
  /** Résumé lu par VoiceOver, et nom de la liste des valeurs. */
  summary: string
  /** Ligne de l'habitude, nommée dans la légende. */
  baseline?: { value: number; label: string }
  /** Un marqueur par mesure, pour des mesures espacées (tour de taille, pesées hebdomadaires). */
  markers?: boolean
  /** Des points seuls, sans trait, même entre deux jours qui se suivent : une mesure espacée (VO2 max). */
  pointsOnly?: boolean
  /**
   * Un trait par-dessus les jours sans mesure : un tour de taille par semaine, ou des jours sans
   * pesée, font une seule courbe.
   */
  joinGaps?: boolean
  /** Étiquette du dernier point : « 58 bpm ». */
  endLabel?: string
  xLabels?: { index: number; label: string }[]
  /** Mise en forme d'une valeur, au toucher et pour VoiceOver. */
  format?: (value: number) => string
}

const WIDTH = 320
const HEIGHT = 150
const PLOT = { top: 14, right: WIDTH - 36, bottom: 124, left: 6 }
const EDGE = 30

const defaultFormat = (value: number) => formatNumber(value, 1)

type Placed = { index: number; day: string; value: number; x: number; y: number }

/** Courbe d'une seule série (conception, §7.4) : trait de 2 px, coupé là où la mesure manque. */
export function LineChart({
  points,
  domain,
  ticks,
  tone,
  summary,
  baseline,
  markers: markersAsked = false,
  pointsOnly = false,
  joinGaps = false,
  endLabel,
  xLabels = [],
  format = defaultFormat,
}: Props) {
  const [activeIndex, setActiveIndex] = useState<number | null>(null)
  const markers = markersAsked || pointsOnly

  const [low, high] = domain[0] <= domain[1] ? domain : [domain[1], domain[0]]
  const xOf = linear([0, Math.max(points.length - 1, 0)], [PLOT.left, PLOT.right])
  const scale = linear([low, high], [PLOT.bottom, PLOT.top])
  const yOf = (value: number) => scale(clamp(value, low, high))

  const placed: Placed[] = points.flatMap((point, index) =>
    point.value === null ? [] : [{ index, day: point.day, value: point.value, x: xOf(index), y: yOf(point.value) }],
  )
  const segments: Placed[][] = []
  for (const point of placed) {
    const current = segments.at(-1)
    if (current && (joinGaps || current.at(-1)!.index === point.index - 1)) current.push(point)
    else segments.push([point])
  }
  const last = placed.at(-1) ?? null
  const active = placed.find((point) => point.index === activeIndex) ?? null

  function pick(event: PointerEvent<SVGSVGElement>) {
    const box = event.currentTarget.getBoundingClientRect()
    if (box.width <= 0 || placed.length === 0) return
    const x = ((event.clientX - box.left) / box.width) * WIDTH
    const nearest = placed.reduce((best, point) => (Math.abs(point.x - x) < Math.abs(best.x - x) ? point : best))
    setActiveIndex(nearest.index)
  }

  const anchorOf = (x: number) => (x < EDGE ? 'start' : x > PLOT.right - EDGE ? 'end' : 'middle')

  return (
    <div className="chart" data-tone={tone}>
      <p className="chart__lecture" role="status">
        {active ? `${formatDayMonth(active.day)} : ${format(active.value)}` : ''}
      </p>
      <svg
        className="chart__trace chart__trace--courbe"
        viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
        role="img"
        aria-label={summary}
        onPointerDown={pick}
        onPointerMove={(event) => {
          if (event.buttons > 0) pick(event)
        }}
      >
        {ticks.map((tick) => (
          <g key={tick}>
            <line className="chart__grille" x1={PLOT.left} x2={PLOT.right} y1={yOf(tick)} y2={yOf(tick)} />
            <text className="chart__axe" x={WIDTH} y={yOf(tick) + 4} textAnchor="end">
              {formatNumber(tick, 1)}
            </text>
          </g>
        ))}
        {baseline && (
          <line
            data-baseline
            className="chart__habitude"
            x1={PLOT.left}
            x2={PLOT.right}
            y1={yOf(baseline.value)}
            y2={yOf(baseline.value)}
          />
        )}
        {active && <line className="chart__repere" x1={active.x} x2={active.x} y1={PLOT.top} y2={PLOT.bottom} />}
        {!pointsOnly &&
          segments.map((segment) => (
            <path
              key={segment[0].index}
              data-segment
              className="chart__courbe"
              d={
                segment.length === 1
                  ? `M${segment[0].x},${segment[0].y} L${segment[0].x},${segment[0].y}`
                  : segment.map((point, i) => `${i === 0 ? 'M' : 'L'}${point.x},${point.y}`).join(' ')
              }
            />
          ))}
        {/* Un jour isolé entre deux trous se voit quand même. */}
        {!markers &&
          segments
            .filter((segment) => segment.length === 1 && segment[0] !== last)
            .map(([point]) => (
              <circle key={point.index} className="chart__point chart__point--isole" cx={point.x} cy={point.y} r={3} />
            ))}
        {placed.map((point) =>
          point === last ? (
            <circle
              key={point.index}
              data-last
              data-marker={markers ? true : undefined}
              className="chart__point"
              cx={point.x}
              cy={point.y}
              r={5}
            />
          ) : markers ? (
            <circle key={point.index} data-marker className="chart__point" cx={point.x} cy={point.y} r={4} />
          ) : null,
        )}
        {active && active !== last && <circle className="chart__point" cx={active.x} cy={active.y} r={5} />}
        {endLabel && last && (
          <text
            className="chart__etiquette"
            x={last.x}
            y={last.y - 10 < 10 ? last.y + 20 : last.y - 10}
            textAnchor={anchorOf(last.x)}
          >
            {endLabel}
          </text>
        )}
        {xLabels.map(({ index, label }) => (
          <text key={index} className="chart__axe" x={xOf(index)} y={HEIGHT - 8} textAnchor={anchorOf(xOf(index))}>
            {label}
          </text>
        ))}
      </svg>
      <ul className="visually-hidden" aria-label={summary}>
        {placed.map((point) => (
          <li key={point.index}>{`${formatDayMonth(point.day)} : ${format(point.value)}`}</li>
        ))}
      </ul>
      {baseline && (
        <ul className="chart__legende">
          <li>
            <svg width="18" height="8" viewBox="0 0 18 8" aria-hidden="true">
              <line className="chart__habitude" x1={0} x2={18} y1={4} y2={4} />
            </svg>
            <span>{baseline.label}</span>
          </li>
        </ul>
      )}
    </div>
  )
}
