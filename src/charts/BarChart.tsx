import { useId, useState } from 'react'
import type { Category } from '../ui/categories'
import { clamp, linear } from './scale'

export type Bar = {
  key: string
  /** Libellé de l'axe : « L », « 23 ». */
  label: string
  /** `null` : pas de mesure, le libellé reste sans colonne. */
  value: number | null
  /** En retrait (40 %), quand l'histoire porte sur d'autres colonnes. */
  muted?: boolean
  /** Valeur mise en forme, affichée au toucher et lue par VoiceOver : « 7 820 pas ». */
  display: string
  /** Libellé complet (la date), affiché au toucher à la place de `label`. */
  detail?: string
}

type Props = {
  bars: Bar[]
  /** Haut de l'échelle ; une valeur au-dessus est plafonnée au tracé. */
  max: number
  /** Lignes de référence, nommées dans la légende ; `strong` pour l'objectif. */
  references?: { value: number; label: string; strong?: boolean }[]
  ticks?: { value: number; label: string }[]
  tone: Category
  /** Résumé lu par VoiceOver, et nom de la liste des valeurs. */
  summary: string
  /** Taille du tracé, en points : 320 × 150 par défaut, plus petite dans une carte. */
  width?: number
  height?: number
  /** Faux quand le texte voisin nomme déjà les lignes de référence. */
  legend?: boolean
  /** Pastilles de la légende, avant les lignes de référence : ce que disent les colonnes pleines et en retrait. */
  swatches?: { label: string; muted?: boolean }[]
}

/** Place des graduations, à droite du tracé. */
const TICKS_ROOM = 36
/** Place des libellés de l'axe, sous le tracé. */
const AXIS_ROOM = 26
const MAX_BAR_WIDTH = 24
const RADIUS = 4
/** Hauteur d'une colonne à zéro : une mesure nulle se voit, sans se confondre avec une absence. */
const ZERO_STUB = 2
/** Place d'un libellé d'axe, selon sa longueur ; sous ce pas, l'axe n'en montre qu'un sur deux, sur trois… */
const labelRoom = (bars: Bar[]) => 8 + 7 * Math.max(1, ...bars.map((bar) => bar.label.length))

const describe = (bar: Bar) => `${bar.detail ?? bar.label} : ${bar.display}`

/** Colonnes d'une seule série (conception, §7.4) : 24 px au plus, extrémité arrondie, base carrée. */
export function BarChart({
  bars,
  max,
  references = [],
  ticks = [],
  tone,
  summary,
  width: WIDTH = 320,
  height: HEIGHT = 150,
  legend = true,
  swatches = [],
}: Props) {
  const clipId = useId()
  const [selected, setSelected] = useState<string | null>(null)
  const PLOT = { top: 8, right: ticks.length > 0 ? WIDTH - TICKS_ROOM : WIDTH, bottom: HEIGHT - AXIS_ROOM, left: 0 }

  const top = max > 0 ? max : 1
  const scale = linear([0, top], [PLOT.bottom, PLOT.top])
  const yOf = (value: number) => scale(clamp(value, 0, top))
  const slot = bars.length > 0 ? (PLOT.right - PLOT.left) / bars.length : 0
  const barWidth = Math.min(MAX_BAR_WIDTH, slot * 0.6)
  const labelStep = slot > 0 ? Math.max(1, Math.ceil(labelRoom(bars) / slot)) : 1
  const active = bars.find((bar) => bar.key === selected) ?? null

  return (
    <div className="chart" data-tone={tone}>
      <p className="chart__lecture" role="status">
        {active ? describe(active) : ''}
      </p>
      <div className="chart__cadre">
        <svg className="chart__trace" viewBox={`0 0 ${WIDTH} ${HEIGHT}`} role="img" aria-label={summary}>
          <defs>
            <clipPath id={clipId}>
              <rect x={0} y={0} width={WIDTH} height={PLOT.bottom} />
            </clipPath>
          </defs>
          {ticks.map((tick) => (
            <g key={tick.value}>
              <line className="chart__grille" x1={PLOT.left} x2={PLOT.right} y1={yOf(tick.value)} y2={yOf(tick.value)} />
              <text className="chart__axe" x={WIDTH} y={yOf(tick.value) + 4} textAnchor="end">
                {tick.label}
              </text>
            </g>
          ))}
          <line className="chart__grille" x1={PLOT.left} x2={PLOT.right} y1={PLOT.bottom} y2={PLOT.bottom} />
          {/* La colonne descend sous la base, coupée : seul son haut est arrondi. */}
          <g clipPath={`url(#${clipId})`}>
            {bars.map((bar, index) => {
              if (bar.value === null) return null
              const y = Math.min(yOf(bar.value), PLOT.bottom - ZERO_STUB)
              const dimmed = active ? active.key !== bar.key : bar.muted === true
              return (
                <rect
                  key={bar.key}
                  data-bar
                  data-muted={bar.muted ? 'true' : undefined}
                  className={dimmed ? 'chart__colonne chart__colonne--retrait' : 'chart__colonne'}
                  x={PLOT.left + index * slot + (slot - barWidth) / 2}
                  y={y}
                  width={barWidth}
                  height={PLOT.bottom - y + RADIUS}
                  rx={Math.min(RADIUS, barWidth / 2)}
                />
              )
            })}
          </g>
          {references.map((reference) => (
            <line
              key={reference.label}
              data-reference
              className={reference.strong ? 'chart__reference chart__reference--forte' : 'chart__reference'}
              x1={PLOT.left}
              x2={PLOT.right}
              y1={yOf(reference.value)}
              y2={yOf(reference.value)}
            />
          ))}
          {bars.map((bar, index) =>
            // L'axe garde toujours le dernier libellé (le jour le plus récent).
            (bars.length - 1 - index) % labelStep === 0 ? (
              <text
                key={bar.key}
                data-axis-x
                className="chart__axe"
                x={PLOT.left + index * slot + slot / 2}
                y={HEIGHT - 8}
                textAnchor="middle"
              >
                {bar.label}
              </text>
            ) : null,
          )}
        </svg>
        <ul className="chart__touches" aria-label={summary}>
          {bars.map((bar, index) => (
            <li
              key={bar.key}
              style={{ left: `${((PLOT.left + index * slot) / WIDTH) * 100}%`, width: `${(slot / WIDTH) * 100}%` }}
            >
              <button
                type="button"
                onClick={() => setSelected((current) => (current === bar.key ? null : bar.key))}
              >
                <span className="visually-hidden">{describe(bar)}</span>
              </button>
            </li>
          ))}
        </ul>
      </div>
      {legend && swatches.length + references.length > 0 && (
        <ul className="chart__legende">
          {swatches.map((swatch) => (
            <li key={swatch.label}>
              <span className={swatch.muted ? 'legende-colonne legende-colonne--retrait' : 'legende-colonne'} aria-hidden="true" />
              <span>{swatch.label}</span>
            </li>
          ))}
          {references.map((reference) => (
            <li key={reference.label}>
              <svg width="18" height="8" viewBox="0 0 18 8" aria-hidden="true">
                <line
                  className={reference.strong ? 'chart__reference chart__reference--forte' : 'chart__reference'}
                  x1={0}
                  x2={18}
                  y1={4}
                  y2={4}
                />
              </svg>
              <span>{reference.label}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
