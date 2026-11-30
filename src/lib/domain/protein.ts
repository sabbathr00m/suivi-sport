import { addDays } from './week.js'

/** Total de protéines du jour, en grammes. */
export function dailyProtein(entries: { grams: number }[]): number {
  return entries.reduce((total, entry) => total + entry.grams, 0)
}

/** La cible est atteinte dès qu'on l'égale. */
export function isTargetMet(total: number, target: number): boolean {
  return total >= target
}

/** Plancher de protéines repéré sur l'anneau (décision de Brayan : cible 120 g, plancher 100 g). */
export const PROTEIN_FLOOR_G = 100

/** Jours du graphique des protéines : la semaine glissante qui finit aujourd'hui. */
export const PROTEIN_WEEK_DAYS = 7

export type ProteinDay = { day: string; grams: number | null; met: boolean }

/**
 * Protéines des 7 jours qui finissent le `today`, du plus ancien au plus récent. Comme pour les
 * signaux, un jour sans saisie (absent, ou 0 g sans cible atteinte) n'est pas une donnée : `null`.
 */
export function proteinWeek(
  records: { day: string; proteinG: number; targetMet: boolean }[],
  today: string,
): ProteinDay[] {
  const week: ProteinDay[] = []
  for (let offset = PROTEIN_WEEK_DAYS - 1; offset >= 0; offset--) {
    const day = addDays(today, -offset)
    const record = records.filter((candidate) => candidate.day === day).at(-1)
    if (!record || (record.proteinG === 0 && !record.targetMet)) week.push({ day, grams: null, met: false })
    else week.push({ day, grams: record.proteinG, met: record.targetMet })
  }
  return week
}
