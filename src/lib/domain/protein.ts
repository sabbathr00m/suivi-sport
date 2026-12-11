// Extension explicite : ce module est aussi chargé par les fonctions serveur (api/), en ESM natif.
import { addDays, parisClock, parisDay } from './week.js'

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

// — Heure des repas (11/12/2026) : chaque saisie porte l'heure de Paris, « HH:MM », facultative. —

/** Une saisie du jour : un repas, ses grammes, et son heure quand elle est connue. */
type TimedMeal = { label: string; grams: number; time?: string }

const MEAL_TIME = /^([01]\d|2[0-3]):[0-5]\d$/

/** Vrai pour une heure « HH:MM » de 00:00 à 23:59 : la seule forme gardée dans les saisies. */
export function isMealTime(value: unknown): value is string {
  return typeof value === 'string' && MEAL_TIME.test(value)
}

/**
 * Heure d'un repas ajouté maintenant à la journée `day` : celle de Paris, si `day` est bien le jour
 * de Paris. Une app restée ouverte après minuit écrit encore dans la veille : l'heure du nouveau
 * jour y serait fausse, le repas reste alors sans heure (Brayan peut en donner une).
 */
export function mealTimeFor(now: Date, day: string): string | undefined {
  return parisDay(now) === day ? parisClock(now) : undefined
}

/**
 * Saisies dans l'ordre de la journée, chacune avec sa place dans la liste enregistrée (celle que
 * « Retirer » et le changement d'heure désignent). Les saisies sans heure (d'avant le 11/12/2026,
 * réécrites par l'ancienne version, ou ajoutées à la veille après minuit) viennent d'abord, dans
 * l'ordre de saisie ; puis les autres par heure, à égalité dans l'ordre de saisie.
 */
export function inMealOrder<T extends TimedMeal>(entries: readonly T[]): { entry: T; index: number }[] {
  return entries
    .map((entry, index) => ({ entry, index }))
    .sort((a, b) => {
      // « HH:MM » se compare comme du texte ; une saisie sans heure passe devant.
      const left = a.entry.time ?? ''
      const right = b.entry.time ?? ''
      if (left !== right) return left < right ? -1 : 1
      return a.index - b.index
    })
}

/** La même saisie : même repas, mêmes grammes, même heure (ou aucune des deux). */
export function sameEntry(entry: TimedMeal | undefined, other: TimedMeal): boolean {
  return entry !== undefined && entry.label === other.label && entry.grams === other.grams && entry.time === other.time
}
