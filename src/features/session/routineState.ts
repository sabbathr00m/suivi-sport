export type RoutineKind = 'warmup' | 'cooldown'

/** Étapes cochées de l'échauffement et du retour au calme, par leur rang ; échauffement terminé. */
export type RoutineState = {
  warmup: { checked: number[]; done: boolean }
  cooldown: { checked: number[] }
}

// Gardées sur l'appareil pour la journée, comme l'exercice choisi : rien en base.
const PREFIX = 'suivi-sport:routine:'
const keyOf = (day: string) => `${PREFIX}${day}`

const empty = (): RoutineState => ({ warmup: { checked: [], done: false }, cooldown: { checked: [] } })

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/** Rangs valables et sans doublon : une valeur abîmée ne coche rien de travers. */
function indexes(value: unknown): number[] {
  if (!Array.isArray(value)) return []
  return [...new Set(value.filter((index): index is number => Number.isInteger(index) && index >= 0))]
}

/** Cases cochées du jour `day` (`yyyy-MM-dd`) ; rien de coché si rien n'est gardé ou lisible. */
export function readRoutineState(day: string): RoutineState {
  let stored: unknown
  try {
    stored = JSON.parse(localStorage.getItem(keyOf(day)) ?? 'null')
  } catch {
    return empty()
  }
  if (!isRecord(stored)) return empty()
  const warmup = isRecord(stored.warmup) ? stored.warmup : {}
  const cooldown = isRecord(stored.cooldown) ? stored.cooldown : {}
  return {
    warmup: { checked: indexes(warmup.checked), done: warmup.done === true },
    cooldown: { checked: indexes(cooldown.checked) },
  }
}

/** Garde les cases du jour ; celles des jours précédents ne servent plus et sont effacées. */
export function writeRoutineState(day: string, state: RoutineState): void {
  try {
    for (const key of Object.keys(localStorage)) {
      if (key.startsWith(PREFIX) && key !== keyOf(day)) localStorage.removeItem(key)
    }
    localStorage.setItem(keyOf(day), JSON.stringify(state))
  } catch {
    // Stockage indisponible (navigation privée, quota) : les cases tiennent tant que l'app reste ouverte.
  }
}
