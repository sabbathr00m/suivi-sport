import { inkOn, resolveColor, useDarkScheme } from './color'

type Part = {
  key: string
  label: string
  minutes: number
  /** Durée mise en forme : « 4 h 02 », « 12 min ». */
  display: string
  /** Couleur CSS du bloc, jeton compris : `var(--sommeil-leger)`. */
  color: string
}

const WIDTH = 320
const HEIGHT = 28
const GAP = 2
const RADIUS = 4
/** Largeur sous laquelle la durée ne tient pas dans le bloc : elle passe dans la légende. */
const MIN_PRINT_WIDTH = 44

/** Barre segmentée haute (phases d'une nuit, conception §7.4) : blocs à 2 px d'écart, légende. */
export function SegmentedBar({ parts, summary }: { parts: Part[]; summary: string }) {
  // Les jetons changent de valeur avec le thème : l'encre des durées est recalculée.
  useDarkScheme()

  const shown = parts.filter((part) => part.minutes > 0)
  const total = shown.reduce((sum, part) => sum + part.minutes, 0)
  if (total <= 0) return null

  const room = WIDTH - GAP * (shown.length - 1)
  const widths = shown.map((part) => (part.minutes / total) * room)
  const blocks = shown.map((part, index) => ({
    part,
    x: widths.slice(0, index).reduce((sum, width) => sum + width + GAP, 0),
    width: widths[index],
    printed: widths[index] >= MIN_PRINT_WIDTH,
  }))

  return (
    <div className="segments">
      <svg className="segments__trace" viewBox={`0 0 ${WIDTH} ${HEIGHT}`} role="img" aria-label={summary}>
        {blocks.map(({ part, x, width, printed }) => (
          <g key={part.key}>
            <rect x={x} y={0} width={width} height={HEIGHT} rx={Math.min(RADIUS, width / 2)} style={{ fill: part.color }} />
            {printed && (
              <text
                className="segments__duree"
                data-ink={inkOn(resolveColor(part.color))}
                x={x + width / 2}
                y={HEIGHT / 2}
                dominantBaseline="central"
                textAnchor="middle"
              >
                {part.display}
              </text>
            )}
          </g>
        ))}
      </svg>
      <ul className="segments__legende" aria-hidden="true">
        {blocks.map(({ part, printed }) => (
          <li key={part.key}>
            <span className="segments__pastille" style={{ background: part.color }} />
            <span>{printed ? part.label : `${part.label} ${part.display}`}</span>
          </li>
        ))}
      </ul>
      <ul className="visually-hidden" aria-label={summary}>
        {shown.map((part) => (
          <li key={part.key}>{`${part.label} : ${part.display}`}</li>
        ))}
      </ul>
    </div>
  )
}
