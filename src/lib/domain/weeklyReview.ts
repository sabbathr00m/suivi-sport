// Extension explicite : ce module est aussi chargé par la fonction serveur, en ESM natif.
import { addDays, isoWeekday } from './week.js'

/**
 * Période d'un bilan ouvert le jour `today` : les sept jours complets qui précèdent. Un seul
 * bilan par semaine (lundi–dimanche, spec §12) : `weekOf` est le lundi de la semaine en cours.
 */
export function reviewPeriod(today: string): { from: string; to: string; weekOf: string } {
  return {
    from: addDays(today, -7),
    to: addDays(today, -1),
    weekOf: addDays(today, 1 - isoWeekday(today)),
  }
}

/** Chiffres de la période, affichés à Brayan et transmis au modèle en résumé. */
export type WeekStats = {
  from: string
  to: string
  sessions: { done: number; planned: number }
  protein: { daysMet: number; daysLogged: number; targetG: number }
  weight: { averageKg: number | null; trendKgPerWeek: number | null }
  waist: { lastCm: number | null; deltaCm4Weeks: number | null }
}
