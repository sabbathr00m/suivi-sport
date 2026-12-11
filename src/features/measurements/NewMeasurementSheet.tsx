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

/**
 * Poids ou tour de taille : vide → `null`, sinon un nombre entre `min` et `max`, sinon `NaN`.
 * Les bornes arrêtent une faute de frappe (« 845 » pour 84,5), qui deviendrait sinon la pesée de
 * référence de la demi-journée (11/12/2026).
 */
function parseBounded(text: string, min: number, max: number): number | null {
  if (text.trim() === '') return null
  const value = parseDecimal(text)
  return value >= min && value <= max ? value : Number.NaN
}

/**
 * Feuille « Nouvelle mesure » (conception, §8.4 ; maquette 13:722). Depuis le 11/12/2026, le poids,
 * le tour de taille, ou les deux : le poids arrive aussi de la balance par Apple Santé.
 */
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

    const weightKg = parseBounded(form.weight, 30, 250)
    if (Number.isNaN(weightKg)) {
      setError('Indiquez un poids entre 30 et 250\u00a0kg.')
      return
    }
    const waistCm = parseBounded(form.waist, 40, 200)
    if (Number.isNaN(waistCm)) {
      setError('Indiquez un tour de taille entre 40 et 200\u00a0cm.')
      return
    }
    if (weightKg === null && waistCm === null) {
      setError('Indiquez votre poids, votre tour de taille, ou les deux.')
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
          <p className="mesure-du-jour__note">
            Poids, tour de taille ou les deux. Avant midi, le poids compte comme pesée du matin, après comme pesée du
            soir, et remplace celui de la balance pour cette demi-journée. Une nouvelle saisie de mensurations remplace
            celle du jour.
          </p>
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
