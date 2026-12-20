/**
 * Séance choisie à la main pour un jour (20/12/2026) : tant que rien n'est commencé ce jour-là, elle
 * remplace la séance suivante du programme. Gardée sur l'appareil seulement, pour le jour même :
 * une fois la séance commencée, la séance en base fait foi, et la suivante repart de celle-ci.
 */
const KEY = 'seance-choisie'

export function readDayChoice(day: string): string | null {
  try {
    const stored = JSON.parse(localStorage.getItem(KEY) ?? 'null') as { day?: unknown; programDayId?: unknown } | null
    return stored && stored.day === day && typeof stored.programDayId === 'string' ? stored.programDayId : null
  } catch {
    return null
  }
}

export function writeDayChoice(day: string, programDayId: string): void {
  try {
    localStorage.setItem(KEY, JSON.stringify({ day, programDayId }))
  } catch {
    // Stockage indisponible : la séance proposée reste celle du programme.
  }
}
