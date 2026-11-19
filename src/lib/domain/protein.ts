/** Total de protéines du jour, en grammes. */
export function dailyProtein(entries: { grams: number }[]): number {
  return entries.reduce((total, entry) => total + entry.grams, 0)
}

/** La cible est atteinte dès qu'on l'égale. */
export function isTargetMet(total: number, target: number): boolean {
  return total >= target
}
