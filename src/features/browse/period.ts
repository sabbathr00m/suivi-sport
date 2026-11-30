import { addDays } from '../../lib/domain/week'

/** Périodes des détails (conception, §8.4). */
export type Period = '7j' | '1m' | '6m'

export const PERIOD_OPTIONS: { value: Period; label: string }[] = [
  { value: '7j', label: '7 jours' },
  { value: '1m', label: '1 mois' },
  { value: '6m', label: '6 mois' },
]

/** Jours couverts : 6 mois font 26 semaines, dans les 183 jours lus de la montre. */
const PERIOD_DAYS: Record<Period, number> = { '7j': 7, '1m': 30, '6m': 182 }

/** « Moyenne des 7 derniers jours ». */
export const PERIOD_SPAN: Record<Period, string> = {
  '7j': '7 derniers jours',
  '1m': '30 derniers jours',
  '6m': '6 derniers mois',
}

/** Jours de la période, aujourd'hui compris. */
export function periodRange(period: Period, today: string): { from: string; to: string } {
  return { from: addDays(today, -(PERIOD_DAYS[period] - 1)), to: today }
}

/**
 * Haut d'une échelle : la plus grande valeur entre les données et les références, arrondie au
 * pas au-dessus. Une valeur extrême reste ainsi dans le tracé, et la ligne de l'objectif aussi.
 */
export function niceMax(values: (number | null)[], references: number[], step: number): number {
  const top = Math.max(step, ...references, ...values.flatMap((value) => (value === null ? [] : [value])))
  return Math.ceil(top / step) * step
}

/** Graduations de 0 au haut de l'échelle, au pas donné. */
export function ticksUpTo(max: number, step: number, format: (value: number) => string): { value: number; label: string }[] {
  const ticks: { value: number; label: string }[] = []
  for (let value = 0; value <= max + 1e-9; value += step) ticks.push({ value, label: format(value) })
  return ticks
}

/** Domaine d'une courbe : les valeurs, avec une marge, en nombres entiers. */
export function domainOf(values: number[], margin: number): [number, number] {
  if (values.length === 0) return [0, 1]
  return [Math.floor(Math.min(...values) - margin), Math.ceil(Math.max(...values) + margin)]
}

/**
 * Graduations rondes (pas de 1, 2 ou 5 × 10ⁿ, environ trois intervalles) à l'intérieur du
 * domaine : la courbe garde toute la hauteur, les lignes tombent sur des valeurs lisibles.
 */
export function roundTicks([low, high]: [number, number]): number[] {
  if (high <= low) return [low]
  const rough = (high - low) / 3
  const power = 10 ** Math.floor(Math.log10(rough))
  const error = rough / power
  const step = power * (error >= Math.sqrt(50) ? 10 : error >= Math.sqrt(10) ? 5 : error >= Math.sqrt(2) ? 2 : 1)
  const ticks: number[] = []
  for (let index = Math.ceil(low / step); index * step <= high + 1e-9; index++) {
    // Arrondi : un pas décimal ne laisse pas de 40,50000001.
    ticks.push(Number((index * step).toFixed(10)))
  }
  return ticks
}
