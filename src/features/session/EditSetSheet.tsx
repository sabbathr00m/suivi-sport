import { useState } from 'react'
import { SECONDS_STEP } from '../../lib/domain/progression'
import { formatNumber } from '../../lib/format'
import { PrimaryButton, SecondaryButton } from '../../ui/Button'
import { Sheet } from '../../ui/Sheet'
import type { loadControl } from './exerciseText'
import { Stepper } from './Stepper'
import type { SessionSet } from './types'

type Props = {
  set: SessionSet
  /** Rang de la série dans son exercice, celui des pastilles ; à défaut, son numéro. */
  position?: number
  /** Seule la dernière série d'un exercice se supprime. */
  isLast: boolean
  /** Unité de la charge : « kg » ou « kg par haltère ». */
  unit: string
  /** Réglage de la charge, celui du mode séance : pas du matériel ou charges de l'haltère. */
  load: ReturnType<typeof loadControl>
  /** Exercice en secondes : la durée se règle par pas de 5 s. */
  timed: boolean
  onSave(change: { loadKg: number | null; reps: number }): void
  onDelete(): void
  onClose(): void
}

/** Feuille « Série 2 » : mêmes réglages que le mode séance, « Enregistrer », et « Supprimer la série » pour la dernière. */
export function EditSetSheet({ set, position, isLast, unit, load: control, timed, onSave, onDelete, onClose }: Props) {
  const tracksLoad = set.loadKg !== null
  const [load, setLoad] = useState<number | null>(set.loadKg)
  const [reps, setReps] = useState<number | null>(set.reps)
  const [invalid, setInvalid] = useState<string | null>(null)

  function save() {
    if (tracksLoad && !(load !== null && load > 0)) {
      setInvalid('La charge doit être supérieure à 0 kg.')
      return
    }
    if (reps === null || !Number.isInteger(reps) || reps <= 0) {
      setInvalid(
        timed
          ? 'La durée doit être un nombre de secondes supérieur à 0.'
          : 'Le nombre de répétitions doit être un entier supérieur à 0.',
      )
      return
    }
    onSave({ loadKg: tracksLoad ? load : null, reps })
  }

  return (
    <Sheet
      title={`Série ${position ?? set.setNumber}`}
      onClose={onClose}
      footer={<PrimaryButton onClick={save}>Enregistrer</PrimaryButton>}
    >
      <div className="reglages">
        {tracksLoad && (
          <Stepper
            label="la charge"
            title="Charge"
            value={load}
            unit={unit}
            step={control.step}
            next={control.next}
            inputMode="decimal"
            format={(value) => formatNumber(value)}
            hint={control.hint}
            onChange={(value) => {
              setInvalid(null)
              setLoad(value)
            }}
          />
        )}
        <Stepper
          label={timed ? 'la durée' : 'les répétitions'}
          title={timed ? 'Durée' : 'Répétitions'}
          value={reps}
          unit={timed ? 's' : 'rép.'}
          step={timed ? SECONDS_STEP : 1}
          inputMode="numeric"
          format={(value) => formatNumber(value)}
          hint={timed ? `par pas de ${SECONDS_STEP} s` : 'par pas de 1'}
          onChange={(value) => {
            setInvalid(null)
            setReps(value)
          }}
        />
      </div>
      {invalid && (
        <p role="alert" className="seance__erreur">
          {invalid}
        </p>
      )}
      {isLast && <SecondaryButton onClick={onDelete}>Supprimer la série</SecondaryButton>}
    </Sheet>
  )
}
