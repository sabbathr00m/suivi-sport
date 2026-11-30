import { useId, type ReactNode } from 'react'
import { Icon } from '../../ui/Icon'
import { loadText, targetShort } from './exerciseText'
import type { ProgramExercise, SessionSet } from './types'

type Props = {
  exercises: ProgramExercise[]
  sets: SessionSet[]
  /** Exercice en cours, absent de la liste ; `null` quand la séance est terminée. */
  currentId: string | null
  onSelect(exerciseId: string): void
  /** Sous la liste : « Terminer la séance » (tâche 14). */
  footer?: ReactNode
}

/**
 * « À suivre » : les autres exercices avec leur cible et leur charge. Toucher un exercice en
 * fait l'exercice en cours (machine prise) ; un exercice terminé s'affiche replié, coché.
 */
export function NextExercises({ exercises, sets, currentId, onSelect, footer }: Props) {
  const titleId = useId()
  const others = exercises.filter((exercise) => exercise.exerciseId !== currentId)
  if (others.length === 0) return null

  return (
    <section className="carte a-suivre" aria-labelledby={titleId}>
      <h2 id={titleId} className="a-suivre__titre">
        À suivre
      </h2>
      <ul className="a-suivre__liste" aria-label="À suivre">
        {others.map((exercise) => {
          const count = sets.filter((set) => set.exerciseId === exercise.exerciseId).length
          const done = count >= exercise.targetSets
          const load = loadText(exercise)
          const detail = done ? `${count} séries` : load ? `${targetShort(exercise)} · ${load}` : targetShort(exercise)
          return (
            <li key={exercise.exerciseId}>
              <button
                type="button"
                className={done ? 'a-suivre__exercice a-suivre__exercice--fait' : 'a-suivre__exercice'}
                // VoiceOver lit « Leg curl allongé, 3 × 12 » : le nom et la cible ne se collent pas.
                aria-label={`${exercise.name}${done ? ', fait' : ''}, ${detail}`}
                onClick={() => onSelect(exercise.exerciseId)}
              >
                {done && <Icon name="coche" size={16} />}
                <span className="a-suivre__nom">{exercise.name}</span>
                <span className="a-suivre__detail">{detail}</span>
              </button>
            </li>
          )
        })}
      </ul>
      {footer}
    </section>
  )
}
