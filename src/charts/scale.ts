/** Échelle linéaire de `domain` vers `range`. Un domaine plat renvoie le milieu de `range`, jamais NaN. */
export function linear(domain: [number, number], range: [number, number]): (value: number) => number {
  const [d0, d1] = domain
  const [r0, r1] = range
  const span = d1 - d0
  return (value) => (span === 0 ? (r0 + r1) / 2 : r0 + ((value - d0) / span) * (r1 - r0))
}

/** `value` bornée à `[low, high]` : une valeur extrême reste dans le tracé. */
export function clamp(value: number, low: number, high: number): number {
  return Math.min(Math.max(value, low), high)
}
