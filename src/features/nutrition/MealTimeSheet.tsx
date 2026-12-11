import { useState } from 'react'
import { isMealTime } from '../../lib/domain/protein'
import { formatHourMinute, formatNumber } from '../../lib/format'
import { PrimaryButton } from '../../ui/Button'
import { Sheet } from '../../ui/Sheet'
import { TextField } from '../../ui/TextField'
import type { MealEntry } from './nutritionApi'

type Props = {
  entry: MealEntry
  /** Heure « HH:MM » choisie ; l'écran qui a ouvert la feuille l'enregistre, puis la ferme. */
  onSave(time: string): void
  onClose(): void
}

/**
 * Feuille « Heure du repas » (heure des repas, 11/12/2026) : la roue d'heure d'iOS, puis
 * « Enregistrer ». L'heure ne part qu'à ce geste, jamais à chaque cran de la roue.
 */
export function MealTimeSheet({ entry, onSave, onClose }: Props) {
  const [time, setTime] = useState(entry.time ?? '')
  const [invalid, setInvalid] = useState(false)

  function save() {
    // Un champ d'heure peut rendre des secondes (« 09:45:00 ») : seules l'heure et les minutes comptent.
    const value = time.slice(0, 5)
    if (!isMealTime(value)) {
      setInvalid(true)
      return
    }
    onSave(value)
  }

  return (
    <Sheet
      title="Heure du repas"
      subtitle={`${entry.label}, ${formatNumber(entry.grams)} g`}
      onClose={onClose}
      footer={<PrimaryButton onClick={save}>Enregistrer</PrimaryButton>}
    >
      <TextField
        kind="time"
        label="Heure"
        value={time}
        onChange={(value) => {
          setInvalid(false)
          setTime(value)
        }}
      />
      {invalid && (
        <p role="alert" className="message-erreur">
          {`Indiquez l’heure du repas, par exemple ${formatHourMinute('12:30')}.`}
        </p>
      )}
    </Sheet>
  )
}
