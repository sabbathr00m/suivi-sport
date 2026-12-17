/** Une étape d'échauffement ou de retour au calme : « Marche sur place », « 1 min ». */
export type RoutineStep = {
  label: string
  /** Durée ou nombre de répétitions, en texte : « 1 min », « 10 par sens », « 30 s par côté ». */
  dose: string
  /** Clé de la fiche du mouvement (`guides.ts`), ou `null` sans fiche. */
  guide: string | null
}

/** Échauffement ou retour au calme d'un jour du programme (`program_days.warmup` et `cooldown`). */
export type Routine = { minutes: number; steps: RoutineStep[] }

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

function parseStep(value: unknown): RoutineStep | null {
  if (!isRecord(value) || typeof value.label !== 'string') return null
  const label = value.label.trim()
  if (!label) return null
  const guide = value.guide ?? null
  if (guide !== null && typeof guide !== 'string') return null
  return { label, dose: typeof value.dose === 'string' ? value.dose.trim() : '', guide }
}

/**
 * Lit un échauffement ou un retour au calme tel qu'il est en base (jsonb). Une étape mal formée
 * est écartée ; sans durée entière positive ou sans aucune étape valable, il n'y en a pas (`null`) :
 * l'écran de séance ne montre alors rien plutôt qu'une carte vide.
 */
export function parseRoutine(value: unknown): Routine | null {
  if (!isRecord(value) || !Array.isArray(value.steps)) return null
  const { minutes } = value
  if (typeof minutes !== 'number' || !Number.isInteger(minutes) || minutes <= 0) return null
  const steps = value.steps.flatMap((step) => {
    const parsed = parseStep(step)
    return parsed ? [parsed] : []
  })
  return steps.length > 0 ? { minutes, steps } : null
}
