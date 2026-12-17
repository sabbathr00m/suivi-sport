import { loadStep, loadUnitOf, SINGLE_DUMBBELL_EQUIPMENT, stepLoad } from '../../lib/domain/progression'
import { formatNumber } from '../../lib/format'
import type { ProgramExercise, ProgressionCue } from './types'

/**
 * Réglage de la charge d'un exercice : le pas du matériel (« par pas de 2,5 kg »), ou, pour un
 * haltère réglable dont les charges sont connues, les seules charges qu'il permet.
 */
export function loadControl(
  equipment: string,
  dumbbellLoads: readonly number[],
): { step: number; next: (value: number | null, direction: 1 | -1) => number | null; hint: string } {
  const step = loadStep(equipment)
  const listed = equipment === SINGLE_DUMBBELL_EQUIPMENT && dumbbellLoads.some((load) => Number.isFinite(load) && load > 0)
  return {
    step,
    next: (value, direction) => stepLoad(value, direction, equipment, dumbbellLoads),
    hint: listed ? 'charges de l’haltère' : `par pas de ${formatNumber(step)} kg`,
  }
}

/** Consigne quand la charge ne peut plus monter (`ProgramExercise.progressionCue`). */
export const CUE_TEXT: Record<ProgressionCue, string> = {
  'dumbbell-max': 'Haltère au maximum : descente en 4 secondes et pause de 2 secondes au point le plus dur.',
  'bodyweight-top': 'Haut de la fourchette atteint la dernière fois : passez à la variante « Plus dur » de la fiche.',
}

/** Unité de la charge : celle d'un seul haltère pour une paire (« Haltères »), des kilos sinon. */
export function loadUnit(exercise: ProgramExercise): string {
  return loadUnitOf(exercise.equipment)
}

/** « 8-12 » ou « 8 à 12 » selon `separator`, ou « 10 » sans fourchette. */
export function repsRange(exercise: Pick<ProgramExercise, 'targetReps' | 'targetRepsMin'>, separator: string): string {
  const { targetRepsMin: low, targetReps: high } = exercise
  return low !== undefined && low < high ? `${low}${separator}${high}` : `${high}`
}

/** Note du programme utile à la cible : « par jambe » ; « Secondes » ne fait que répéter l'unité. */
function noteOf(exercise: ProgramExercise): string {
  const note = exercise.note?.trim() ?? ''
  if (!note || (exercise.unit === 'seconds' && /^secondes?$/i.test(note))) return ''
  return ` ${note[0].toLowerCase()}${note.slice(1)}`
}

/** « 4 séries de 10 répétitions », « 3 séries de 30 à 45 s », « 3 séries de 8 à 12 répétitions par jambe ». */
export function targetSentence(exercise: ProgramExercise): string {
  const unit = exercise.unit === 'seconds' ? 's' : 'répétitions'
  return `${exercise.targetSets} séries de ${repsRange(exercise, ' à ')} ${unit}${noteOf(exercise)}`
}

/** Forme courte de la liste À suivre : « 3 × 12 », « 4 × 8-12 », « 3 × 30-45 s ». */
export function targetShort(exercise: ProgramExercise): string {
  return `${exercise.targetSets} × ${repsRange(exercise, '-')}${exercise.unit === 'seconds' ? ' s' : ''}`
}

/** Charge de départ : la charge proposée, sinon celle de la dernière fois, sinon rien. */
export function startingLoad(exercise: ProgramExercise): number | null {
  return exercise.suggestedLoad ?? exercise.lastLoad
}

/** « 35 kg », « 12 kg par haltère » ; vide sans charge connue ou au poids du corps. */
export function loadText(exercise: ProgramExercise): string {
  const load = startingLoad(exercise)
  if (!exercise.tracksLoad) return 'poids du corps'
  return load === null ? '' : `${formatNumber(load)} ${loadUnit(exercise)}`
}
