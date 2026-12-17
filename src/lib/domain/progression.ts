export type LoadHistoryEntry = {
  /** Jour de la séance, `yyyy-MM-dd`. */
  day: string
  load: number
  allRepsCompleted: boolean
  /** Heure de la dernière série de la séance (ISO), quand on la connaît. */
  performedAt?: string
  /** Instant (ISO) où la version du programme de la séance a pris effet, quand on le connaît. */
  versionCreatedAt?: string
  /** Répétitions (ou secondes) de toutes les séries de la séance, quand on les connaît. */
  totalReps?: number
  /**
   * Séance validée face à la cible de sa propre version du programme, quand on la connaît.
   * `allRepsCompleted` juge face à la cible d'aujourd'hui, qu'une proposition de volume a pu relever.
   */
  validatedThen?: boolean
}

/**
 * Charge à proposer pour la prochaine séance, ou `null` si rien ne justifie d'augmenter.
 * `history` est chronologique (la séance la plus récente en dernier). Règle du programme
 * (docs/programme-muscu-4j.md), retenue par Brayan le 29 novembre 2026 : dès que toutes
 * les séries de la dernière séance passent, +`increment` la séance suivante.
 */
export function nextLoad(history: LoadHistoryEntry[], increment: number): number | null {
  const last = history.at(-1)
  if (!last || !last.allRepsCompleted) return null
  return last.load + increment
}

/** Pas de charge du programme : +2,5 kg dès que toutes les séries passent. */
export const LOAD_INCREMENT_KG = 2.5

/**
 * Pas d'un haltère. Celui de la salle de Brayan n'est pas encore connu : 2,5 kg par défaut,
 * dans une constante à part pour le changer sans toucher aux machines.
 */
export const DUMBBELL_INCREMENT_KG = 2.5

/** Pas des exercices en durée, en secondes. */
export const SECONDS_STEP = 5

/** Matériel du catalogue dont la charge notée est celle d'un seul haltère. */
export const DUMBBELL_EQUIPMENT = 'Haltères'

/** Pas de charge d'un exercice selon son matériel. */
export function loadStep(equipment: string): number {
  return equipment === DUMBBELL_EQUIPMENT ? DUMBBELL_INCREMENT_KG : LOAD_INCREMENT_KG
}

/**
 * Un seul haltère réglable, à la maison (lot 2, 17/12/2026) : la charge notée est celle de cet
 * haltère, et elle ne prend que les valeurs que ses disques permettent (`profile.dumbbell_loads`).
 */
export const SINGLE_DUMBBELL_EQUIPMENT = 'Haltère'

/** Un haltère seul ou une paire d'haltères. */
export function isDumbbell(equipment: string): boolean {
  return equipment === SINGLE_DUMBBELL_EQUIPMENT || equipment === DUMBBELL_EQUIPMENT
}

/** Unité de la charge : celle d'un seul haltère pour une paire, des kilos sinon. */
export function loadUnitOf(equipment: string): string {
  return equipment === DUMBBELL_EQUIPMENT ? 'kg par haltère' : 'kg'
}

const round = (value: number) => Math.round(value * 100) / 100

/** Charges possibles de l'haltère, triées et sans doublon ; vide quand le matériel n'en a pas. */
function possibleLoads(equipment: string, dumbbellLoads: readonly number[]): number[] {
  if (equipment !== SINGLE_DUMBBELL_EQUIPMENT) return []
  return [...new Set(dumbbellLoads.filter((load) => Number.isFinite(load) && load > 0))].sort((a, b) => a - b)
}

/**
 * Charge voisine de `load` dans le sens `direction` : la charge possible de l'haltère juste au-dessus
 * ou au-dessous (une valeur saisie hors de la liste rejoint la plus proche dans ce sens ; aux bornes,
 * elle ne bouge pas). Sans liste, ou pour un autre matériel, ± le pas d'aujourd'hui, jamais sous un pas.
 */
export function stepLoad(
  load: number | null,
  direction: 1 | -1,
  equipment: string,
  dumbbellLoads: readonly number[],
): number | null {
  const list = possibleLoads(equipment, dumbbellLoads)
  if (list.length === 0) {
    const step = loadStep(equipment)
    if (load === null) return step
    return direction === 1 ? round(load + step) : Math.max(step, round(load - step))
  }
  if (load === null) return list[0]
  const next = direction === 1 ? list.find((value) => value > load) : list.findLast((value) => value < load)
  return next ?? load
}

export type LoadSuggestion = {
  /** Charge à proposer pour la prochaine séance, ou `null`. */
  load: number | null
  /**
   * L'haltère est au maximum : la dernière séance est à sa charge la plus lourde, et une séance à
   * cette charge a été validée, face à la cible de sa propre version (une hausse de volume venue
   * ensuite ne l'efface pas). Plus rien au-dessus : la consigne de tempo prend le relais.
   */
  atMax: boolean
}

/**
 * Charge à proposer selon le matériel : la règle de `nextLoad` (toutes les séries validées à la
 * dernière séance), avec, pour l'haltère unique, la charge possible suivante au lieu de +2,5 kg.
 */
export function suggestLoad(
  history: LoadHistoryEntry[],
  equipment: string,
  dumbbellLoads: readonly number[],
): LoadSuggestion {
  const list = possibleLoads(equipment, dumbbellLoads)
  if (list.length === 0) return { load: nextLoad(history, loadStep(equipment)), atMax: false }
  const last = history.at(-1)
  if (!last) return { load: null, atMax: false }
  // Une fois le maximum validé, la consigne reste : la descente lente qu'elle demande fait d'abord
  // perdre des répétitions, et la séance suivante, non validée, ne doit pas l'effacer. Le bilan
  // relève ensuite le volume : la validation se juge alors face à la cible de sa propre séance.
  const max = list[list.length - 1]
  const atMax =
    last.load >= max && history.some((entry) => entry.load >= max && (entry.validatedThen ?? entry.allRepsCompleted))
  if (!last.allRepsCompleted) return { load: null, atMax }
  const next = list.find((value) => value > last.load)
  return next === undefined ? { load: null, atMax: true } : { load: next, atMax: false }
}
