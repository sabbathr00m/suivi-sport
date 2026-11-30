import { DUMBBELL_EQUIPMENT } from '../../lib/domain/progression'
import { formatNumber } from '../../lib/format'
import type { ProgramExercise } from './types'

/** Unité de la charge : celle d'un seul haltère pour le matériel « Haltères ». */
export function loadUnit(exercise: ProgramExercise): string {
  return exercise.equipment === DUMBBELL_EQUIPMENT ? 'kg par haltère' : 'kg'
}

/** Note du programme utile à la cible : « par jambe » ; « Secondes » ne fait que répéter l'unité. */
function noteOf(exercise: ProgramExercise): string {
  const note = exercise.note?.trim() ?? ''
  if (!note || (exercise.unit === 'seconds' && /^secondes?$/i.test(note))) return ''
  return ` ${note[0].toLowerCase()}${note.slice(1)}`
}

/** « 4 séries de 10 répétitions », « 3 séries de 40 s », « 3 séries de 10 répétitions par jambe ». */
export function targetSentence(exercise: ProgramExercise): string {
  const unit = exercise.unit === 'seconds' ? 's' : 'répétitions'
  return `${exercise.targetSets} séries de ${exercise.targetReps} ${unit}${noteOf(exercise)}`
}

/** Forme courte de la liste À suivre : « 3 × 12 », « 3 × 40 s ». */
export function targetShort(exercise: ProgramExercise): string {
  return `${exercise.targetSets} × ${exercise.targetReps}${exercise.unit === 'seconds' ? ' s' : ''}`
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
