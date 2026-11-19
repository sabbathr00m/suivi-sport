import { useState, type FormEvent } from 'react'
import { formatNumber, parseDecimal } from '../../lib/format'
import type { ProgramExercise, SetInput } from './types'

type Props = {
  exercise: ProgramExercise
  onLog(input: SetInput): void
}

/** Saisie d'une série : valeurs préremplies pour valider d'un seul geste. */
export function SetRow({ exercise, onLog }: Props) {
  const startingLoad = exercise.suggestedLoad ?? exercise.lastLoad
  const [load, setLoad] = useState(startingLoad === null ? '' : formatNumber(startingLoad))
  const [reps, setReps] = useState(String(exercise.targetReps))
  const [error, setError] = useState<string | null>(null)

  const timed = exercise.unit === 'seconds'

  function handleSubmit(event: FormEvent) {
    event.preventDefault()

    const loadKg = exercise.tracksLoad ? parseDecimal(load) : null
    if (loadKg !== null && !(loadKg > 0)) {
      setError('La charge doit être supérieure à 0 kg.')
      return
    }
    const count = parseDecimal(reps)
    if (!Number.isInteger(count) || count <= 0) {
      setError(
        timed
          ? 'La durée doit être un nombre de secondes supérieur à 0.'
          : 'Le nombre de répétitions doit être un entier supérieur à 0.',
      )
      return
    }

    setError(null)
    onLog({ exerciseId: exercise.exerciseId, loadKg, reps: count })
  }

  return (
    <form className="stack" onSubmit={handleSubmit} noValidate>
      <div className="row">
        {exercise.tracksLoad && (
          <label className="field">
            <span>Charge (kg)</span>
            <input
              type="text"
              inputMode="decimal"
              autoComplete="off"
              value={load}
              onChange={(event) => setLoad(event.target.value)}
            />
          </label>
        )}
        <label className="field">
          <span>{timed ? 'Secondes' : 'Répétitions'}</span>
          <input
            type="text"
            inputMode="numeric"
            autoComplete="off"
            value={reps}
            onChange={(event) => setReps(event.target.value)}
          />
        </label>
      </div>
      {error && (
        <p role="alert" className="notice notice--error">
          {error}
        </p>
      )}
      <button type="submit" className="button button--block">
        Valider la série
      </button>
    </form>
  )
}
