import { useId, useState, type FormEvent } from 'react'
import { parisDay } from '../../lib/domain/week'
import { formatDayLong, parseDecimal } from '../../lib/format'
import { PrimaryButton } from '../../ui/Button'
import { Icon } from '../../ui/Icon'
import { Sheet } from '../../ui/Sheet'
import { TextField } from '../../ui/TextField'
import type { Measurement } from './measurementsApi'

type Props = {
  date: Date
  /** Enregistre la mesure du jour ; vrai si elle est enregistrée. */
  onSave(entry: Omit<Measurement, 'measuredOn'>): Promise<boolean>
  onClose(): void
}

const EMPTY = { weight: '', waist: '', arm: '', thigh: '', chest: '' }
const SAVE_ERROR = 'La mesure n’a pas été enregistrée. Elle reste affichée ; réessayez quand le réseau revient.'

/** Champ facultatif : vide → `null`, sinon un nombre strictement positif, sinon `NaN`. */
function parseOptional(text: string): number | null {
  if (text.trim() === '') return null
  const value = parseDecimal(text)
  return value > 0 ? value : Number.NaN
}

/** Feuille « Nouvelle mesure » (conception, §8.4 ; maquette 13:722) : validation et messages d'avant. */
export function NewMeasurementSheet({ date, onSave, onClose }: Props) {
  const formId = useId()
  const [form, setForm] = useState(EMPTY)
  const [error, setError] = useState<string | null>(null)
  const [state, setState] = useState<'saisie' | 'envoi' | 'enregistree'>('saisie')

  const field = (name: keyof typeof EMPTY) => ({
    value: form[name],
    onChange: (value: string) => setForm((current) => ({ ...current, [name]: value })),
  })

  async function handleSubmit(event: FormEvent) {
    event.preventDefault()
    if (state === 'envoi') return

    const weightKg = parseDecimal(form.weight)
    if (!(weightKg > 0)) {
      setError('Indiquez votre poids en kg, supérieur à 0.')
      return
    }
    const waistCm = parseDecimal(form.waist)
    if (!(waistCm > 0)) {
      setError('Indiquez votre tour de taille en cm, supérieur à 0.')
      return
    }
    const armCm = parseOptional(form.arm)
    const thighCm = parseOptional(form.thigh)
    const chestCm = parseOptional(form.chest)
    if ([armCm, thighCm, chestCm].some((value) => Number.isNaN(value))) {
      setError('Les mesures optionnelles doivent être des nombres supérieurs à 0, ou rester vides.')
      return
    }

    setError(null)
    setState('envoi')
    const saved = await onSave({ weightKg, waistCm, armCm, thighCm, chestCm })
    if (saved) {
      setState('enregistree')
    } else {
      setState('saisie')
      setError(SAVE_ERROR)
    }
  }

  const footer =
    state === 'enregistree' ? (
      <PrimaryButton onClick={onClose}>Terminé</PrimaryButton>
    ) : (
      <PrimaryButton type="submit" form={formId} disabled={state === 'envoi'}>
        Enregistrer la mesure
      </PrimaryButton>
    )

  return (
    <Sheet title="Nouvelle mesure" subtitle={formatDayLong(parisDay(date))} onClose={onClose} footer={footer}>
      {state === 'enregistree' ? (
        <p role="status" className="feuille__confirmation">
          <Icon name="coche" size={20} />
          Mesure enregistrée.
        </p>
      ) : (
        <form id={formId} className="mesure-du-jour" onSubmit={handleSubmit} noValidate>
          <TextField label="Poids" accessibleLabel="Poids (kg)" unit="kg" large {...field('weight')} />
          <TextField label="Tour de taille" accessibleLabel="Tour de taille (cm)" unit="cm" large {...field('waist')} />
          <h3 className="mesure-du-jour__titre">Mensurations · facultatif</h3>
          <div className="mesure-du-jour__mensurations">
            <TextField label="Bras" accessibleLabel="Bras (cm)" unit="cm" placeholder="—" {...field('arm')} />
            <TextField label="Cuisse" accessibleLabel="Cuisse (cm)" unit="cm" placeholder="—" {...field('thigh')} />
            <TextField label="Poitrine" accessibleLabel="Poitrine (cm)" unit="cm" placeholder="—" {...field('chest')} />
          </div>
          <p className="mesure-du-jour__note">Une mesure par jour : une nouvelle saisie aujourd’hui remplace la précédente.</p>
          {error && (
            <p role="alert" className="message-erreur">
              {error}
            </p>
          )}
        </form>
      )}
    </Sheet>
  )
}
