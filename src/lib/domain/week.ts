import { formatInTimeZone, fromZonedTime } from 'date-fns-tz'

export const TIME_ZONE = 'Europe/Paris'

/** Jour calendaire à Paris, au format `yyyy-MM-dd`. */
export function parisDay(d: Date): string {
  return formatInTimeZone(d, TIME_ZONE, 'yyyy-MM-dd')
}

/**
 * Heure de Paris d'un instant, au format `HH:MM` : la seule écriture de l'heure en chiffres,
 * celle des repas et des synchronisations (heure des repas, 11/12/2026).
 */
export function parisClock(d: Date): string {
  return formatInTimeZone(d, TIME_ZONE, 'HH:mm')
}

/** Heure à Paris, de 0 à 23. */
export function parisHour(d: Date): number {
  return Number(formatInTimeZone(d, TIME_ZONE, 'H'))
}

/**
 * Minuit à Paris d'un jour calendaire, en instant ISO (UTC) : « 2026-12-11 » donne
 * « 2026-12-10T23:00:00.000Z ». Borne basse des lectures de pesées horodatées.
 */
export function parisInstant(day: string): string {
  return fromZonedTime(`${day}T00:00:00`, TIME_ZONE).toISOString()
}

/** Jour de la semaine à Paris : 1 = lundi … 7 = dimanche. */
export function parisWeekday(d: Date): number {
  return Number(formatInTimeZone(d, TIME_ZONE, 'i'))
}

/** Jour de la semaine d'un jour calendaire `yyyy-MM-dd` : 1 = lundi … 7 = dimanche. */
export function isoWeekday(day: string): number {
  return ((new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7) + 1
}

/** Décale un jour calendaire `yyyy-MM-dd` de `days` jours, sans notion de fuseau. */
export function addDays(day: string, days: number): string {
  const date = new Date(`${day}T00:00:00Z`)
  date.setUTCDate(date.getUTCDate() + days)
  return date.toISOString().slice(0, 10)
}

/** Nombre de jours calendaires de `from` à `to` (positif si `to` est après). */
export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000)
}

/** Bornes de la semaine de `d` : lundi 00:00:00 à dimanche 23:59:59, heure de Paris. */
export function weekBounds(d: Date): { start: Date; end: Date } {
  const monday = addDays(parisDay(d), 1 - parisWeekday(d))
  const sunday = addDays(monday, 6)
  return {
    start: fromZonedTime(`${monday}T00:00:00`, TIME_ZONE),
    end: fromZonedTime(`${sunday}T23:59:59`, TIME_ZONE),
  }
}

/** Vrai si `d` tombe dans la semaine (lundi–dimanche, Paris) de `reference`. */
export function isInWeek(d: Date, reference: Date): boolean {
  return weekBounds(d).start.getTime() === weekBounds(reference).start.getTime()
}
