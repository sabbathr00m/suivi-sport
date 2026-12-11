// Extensions explicites : ce module est aussi chargé par la fonction serveur (api/review.ts), en ESM natif.
import { formatInTimeZone } from 'date-fns-tz'
import { isoWeekday, TIME_ZONE } from './domain/week.js'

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

/** Entier arrondi, par groupes de trois chiffres séparés d'une espace insécable : `7 450`. */
export function formatCount(value: number): string {
  return String(Math.round(value)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ')
}

/** Durée en heures décimales, à la minute : `6 h 40`. */
export function formatHours(hours: number): string {
  const minutes = Math.round(hours * 60)
  return `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, '0')}`
}

/** Durée en minutes : « 35 min », puis « 1 h 22 » à partir d'une heure. */
export function formatMinutes(minutes: number): string {
  const rounded = Math.round(minutes)
  return rounded < 60 ? `${rounded} min` : formatHours(rounded / 60)
}

const WEEKDAYS = ['lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi', 'dimanche']
const MONTHS = [
  'janvier',
  'février',
  'mars',
  'avril',
  'mai',
  'juin',
  'juillet',
  'août',
  'septembre',
  'octobre',
  'novembre',
  'décembre',
]

/** Jour de la semaine d'un jour calendaire `yyyy-MM-dd` : « lundi ». */
export function weekdayName(day: string): string {
  return WEEKDAYS[isoWeekday(day) - 1]
}

function dayNumber(day: string): string {
  const value = Number(day.slice(8, 10))
  return value === 1 ? '1er' : String(value)
}

/** « 30 novembre », « 1er décembre ». */
export function formatDayMonth(day: string): string {
  return `${dayNumber(day)} ${MONTHS[Number(day.slice(5, 7)) - 1]}`
}

/** « Lundi 30 novembre ». */
export function formatDayLong(day: string): string {
  const weekday = weekdayName(day)
  return `${weekday[0].toUpperCase()}${weekday.slice(1)} ${formatDayMonth(day)}`
}

/** « du 23 au 29 novembre », « du 30 novembre au 6 décembre ». */
export function formatWeekRange(from: string, to: string): string {
  return from.slice(0, 7) === to.slice(0, 7)
    ? `du ${dayNumber(from)} au ${formatDayMonth(to)}`
    : `du ${formatDayMonth(from)} au ${formatDayMonth(to)}`
}

/** Heure de Paris d'un instant ISO : « 08:12 ». */
export function formatClock(iso: string): string {
  return formatInTimeZone(new Date(iso), TIME_ZONE, 'HH:mm')
}

/**
 * Heure `HH:MM` à la française, avec des espaces insécables pour ne jamais la couper en fin de
 * ligne : « 08:05 » devient « 8 h 05 ». Une seule écriture des heures du jour dans l'app (11/12/2026).
 */
export function formatHourMinute(time: string): string {
  return `${Number(time.slice(0, 2))}\u00a0h\u00a0${time.slice(3, 5)}`
}

/** Heure de Paris d'un instant, à la française : « 14 h 05 » (espaces insécables). */
export function formatTimeOfDay(instant: string | Date): string {
  return formatHourMinute(formatInTimeZone(new Date(instant), TIME_ZONE, 'HH:mm'))
}
