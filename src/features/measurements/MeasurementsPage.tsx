import { useEffect, useState, type FormEvent } from 'react'
import { parisDay } from '../../lib/domain/week'
import { latestPerDay, weightTrend } from '../../lib/domain/weight'
import { formatNumber, formatShortDay, parseDecimal } from '../../lib/format'
import * as api from './measurementsApi'
import type { Measurement } from './measurementsApi'
import { TrendChart } from './TrendChart'

type Props = { date: Date }

const TREND_WEEKS = 3

const EMPTY_FORM = { weight: '', waist: '', arm: '', thigh: '', chest: '' }

/** Champ optionnel : vide → `null`, sinon un nombre strictement positif, sinon `NaN`. */
function parseOptional(text: string): number | null {
  if (text.trim() === '') return null
  const value = parseDecimal(text)
  return value > 0 ? value : Number.NaN
}

export function MeasurementsPage({ date }: Props) {
  const today = parisDay(date)

  const [loading, setLoading] = useState(true)
  const [measurements, setMeasurements] = useState<Measurement[]>([])
  const [form, setForm] = useState(EMPTY_FORM)
  const [error, setError] = useState<string | null>(null)
  const [saved, setSaved] = useState(false)

  useEffect(() => {
    let active = true
    api
      .fetchMeasurements()
      .then((rows) => {
        if (active) setMeasurements(rows)
      })
      .catch(() => {
        if (active) setError('Les mesures n’ont pas pu être chargées.')
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [])

  // Brayan se pèse une fois par semaine (décision du 29 novembre 2026) : une « moyenne
  // sur 7 jours » ne serait que la pesée elle-même. On montre la dernière pesée et sa date,
  // la courbe des pesées, et la tendance sur les 3 dernières semaines.
  const weighIns = latestPerDay(measurements.map((m) => ({ day: m.measuredOn, value: m.weightKg })))
  const lastWeighIn = weighIns.at(-1) ?? null
  const trend = weightTrend(weighIns, TREND_WEEKS)
  const lastWaist = measurements.length > 0 ? measurements[measurements.length - 1].waistCm : null

  const field = (name: keyof typeof EMPTY_FORM) => ({
    value: form[name],
    onChange: (event: { target: { value: string } }) => {
      setSaved(false)
      setForm({ ...form, [name]: event.target.value })
    },
  })

  async function handleSubmit(event: FormEvent) {
    event.preventDefault()
    setSaved(false)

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

    const entry: Measurement = { measuredOn: today, weightKg, waistCm, armCm, thighCm, chestCm }
    setError(null)
    // Optimiste, et une seule mesure par jour : la saisie du jour remplace la précédente.
    setMeasurements((rows) =>
      [...rows.filter((row) => row.measuredOn !== today), entry].sort((a, b) =>
        a.measuredOn.localeCompare(b.measuredOn),
      ),
    )
    setForm(EMPTY_FORM)

    try {
      await api.saveMeasurement(entry)
      setSaved(true)
    } catch {
      setError('La mesure n’a pas été enregistrée. Elle reste affichée ; réessayez quand le réseau revient.')
    }
  }

  if (loading) return <main className="page" aria-busy="true" />

  return (
    <main className="page">
      <h1>Mesures</h1>

      <section className="card stack">
        {lastWeighIn === null ? (
          <p className="muted">Saisissez votre première mesure pour voir la tendance.</p>
        ) : (
          <>
            <div className="row row--between">
              <output className="big-number" aria-label="Dernière pesée">
                {formatNumber(lastWeighIn.value, 1)} kg
              </output>
              <span className="tag">Pesée du {formatShortDay(lastWeighIn.day)}</span>
            </div>
            <div className="row row--between">
              <span className="muted">Tendance sur {TREND_WEEKS} semaines</span>
              <output aria-label="Tendance">
                {trend < 0 ? '−' : trend > 0 ? '+' : ''}
                {formatNumber(Math.abs(trend))} kg / semaine
              </output>
            </div>
            <TrendChart label="Poids, pesées hebdomadaires" unit="kg" points={weighIns} />
            {lastWaist !== null && (
              <p className="muted">Dernier tour de taille : {formatNumber(lastWaist, 1)} cm</p>
            )}
          </>
        )}
      </section>

      <form className="card stack" onSubmit={handleSubmit} noValidate>
        <h2>Mesure du jour</h2>
        <div className="row">
          <label className="field">
            <span>Poids (kg)</span>
            <input type="text" inputMode="decimal" autoComplete="off" {...field('weight')} />
          </label>
          <label className="field">
            <span>Tour de taille (cm)</span>
            <input type="text" inputMode="decimal" autoComplete="off" {...field('waist')} />
          </label>
        </div>
        <p className="muted">Optionnel</p>
        <div className="row">
          <label className="field">
            <span>Bras (cm)</span>
            <input type="text" inputMode="decimal" autoComplete="off" {...field('arm')} />
          </label>
          <label className="field">
            <span>Cuisse (cm)</span>
            <input type="text" inputMode="decimal" autoComplete="off" {...field('thigh')} />
          </label>
          <label className="field">
            <span>Poitrine (cm)</span>
            <input type="text" inputMode="decimal" autoComplete="off" {...field('chest')} />
          </label>
        </div>
        {error && (
          <p role="alert" className="notice notice--error">
            {error}
          </p>
        )}
        {saved && (
          <p role="status" className="notice">
            Mesure enregistrée.
          </p>
        )}
        <button type="submit" className="button button--block">
          Enregistrer
        </button>
      </form>
    </main>
  )
}
