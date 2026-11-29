/** Nombre à la française : virgule décimale, au plus `digits` décimales, sans zéros inutiles. */
export function formatNumber(value: number, digits = 2): string {
  return String(Number(value.toFixed(digits))).replace('.', ',')
}

/** Lit un nombre saisi au clavier, virgule ou point. Renvoie `NaN` si ce n'en est pas un. */
export function parseDecimal(text: string): number {
  const cleaned = text.trim().replace(',', '.')
  return cleaned === '' ? Number.NaN : Number(cleaned)
}

/** Jour calendaire `yyyy-MM-dd` en abrégé : `15/11`. */
export function formatShortDay(day: string): string {
  return `${day.slice(8, 10)}/${day.slice(5, 7)}`
}

/** Écart signé, avec un vrai signe moins : `−1`, `+0,3`, `0`. */
export function formatSigned(value: number, digits = 2): string {
  const rounded = Number(value.toFixed(digits))
  if (rounded === 0) return '0'
  return `${rounded < 0 ? '−' : '+'}${formatNumber(Math.abs(rounded), digits)}`
}
