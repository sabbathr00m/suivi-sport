import { useId, type ReactNode } from 'react'
import { formatNumber } from '../../lib/format'
import { PrimaryButton } from '../../ui/Button'
import { IconBadge } from '../../ui/IconBadge'
import { loadUnit } from './exerciseText'
import type { ProgramExercise, SessionSet } from './types'

type Props = {
  exercises: ProgramExercise[]
  sets: SessionSet[]
  onBack(): void
  /** Retour au calme à cocher, au-dessus de « Revenir à Aujourd’hui ». */
  children?: ReactNode
}

/** Toutes les séries prévues sont enregistrées : la carte remplace l'exercice en cours. */
export function FinishedCard({ exercises, sets, onBack, children }: Props) {
  const titleId = useId()
  return (
    <section className="carte seance-finie" aria-labelledby={titleId}>
      <div className="carte__titre">
        <IconBadge icon="coche" tone="seance" />
        <h2 id={titleId}>Séance terminée</h2>
      </div>
      <p className="texte-secondaire">
        {sets.length} {sets.length > 1 ? 'séries enregistrées' : 'série enregistrée'}
      </p>
      <ul className="seance-finie__exercices">
        {exercises.map((exercise) => {
          const done = sets.filter((set) => set.exerciseId === exercise.exerciseId)
          const last = done.at(-1)
          return (
            <li key={exercise.exerciseId}>
              <span>{exercise.name}</span>
              <span className="texte-secondaire">
                {done.length} {done.length > 1 ? 'séries' : 'série'}
                {last?.loadKg != null && ` · ${formatNumber(last.loadKg)} ${loadUnit(exercise)}`}
              </span>
            </li>
          )
        })}
      </ul>
      {children}
      <PrimaryButton onClick={onBack}>Revenir à Aujourd’hui</PrimaryButton>
    </section>
  )
}
