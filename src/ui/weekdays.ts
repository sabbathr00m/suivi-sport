import type { WeekDayState } from '../lib/domain/training'

/** Noms des jours, du lundi (1) au dimanche (7). */
export const WEEKDAY_NAMES = ['Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi', 'Dimanche']

/** Initiales des jours, du lundi au dimanche. */
export const WEEKDAY_LETTERS = ['L', 'M', 'M', 'J', 'V', 'S', 'D']

/** Ce que dit un rond de la semaine : « Mardi, faite ». Aucun jour n'est « manqué » : les séances se font n'importe quel jour. */
export const WEEK_STATE_LABEL: Record<WeekDayState, string> = {
  faite: 'faite',
  aujourdhui: 'aujourd’hui',
  libre: 'pas de séance',
}
