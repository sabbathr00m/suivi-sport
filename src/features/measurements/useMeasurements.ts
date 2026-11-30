import { useCallback, useEffect, useState } from 'react'
import { PLATEAU_WEEKS } from '../../lib/domain/signals'
import { parisDay } from '../../lib/domain/week'
import { waistChange } from '../../lib/domain/weeklyReview'
import { latestPerDay, trendPoints, weightTrend, type DayPoint } from '../../lib/domain/weight'
import * as api from './measurementsApi'
import type { Measurement } from './measurementsApi'

export type MeasurementsState = {
  loading: boolean
  error: string | null
  measurements: Measurement[]
  /** Une pesée par jour, la dernière saisie faisant foi. */
  weighIns: DayPoint[]
  /** Brayan se pèse chaque semaine : on montre la dernière pesée, jamais une moyenne sur 7 jours. */
  lastWeighIn: DayPoint | null
  /** Tendance sur 3 semaines ; `null` sous deux pesées dans la fenêtre. */
  trendKgPerWeek: number | null
  waist: { lastCm: number | null; deltaCm4Weeks: number | null }
  /** Enregistre la mesure du jour, qui remplace celle déjà saisie ce jour-là. Vrai si elle est enregistrée. */
  save(entry: Omit<Measurement, 'measuredOn'>): Promise<boolean>
  /** Relit les mesures, sans effacer celles qui sont affichées. */
  reload(): void
}

const LOAD_ERROR = 'Les mesures n’ont pas pu être chargées.'
const SAVE_ERROR = 'La mesure n’a pas été enregistrée. Elle reste affichée ; réessayez quand le réseau revient.'

const round = (value: number, digits: number) => Number(value.toFixed(digits))

export function useMeasurements(date: Date): MeasurementsState {
  const today = parisDay(date)

  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [measurements, setMeasurements] = useState<Measurement[]>([])
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let active = true
    setLoading(true)
    api
      .fetchMeasurements()
      .then((rows) => {
        if (!active) return
        setMeasurements(rows)
        setError((current) => (current === LOAD_ERROR ? null : current))
      })
      .catch(() => {
        if (active) setError(LOAD_ERROR)
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [attempt])

  const reload = useCallback(() => setAttempt((count) => count + 1), [])

  const save = useCallback(
    async (input: Omit<Measurement, 'measuredOn'>) => {
      const entry: Measurement = { measuredOn: today, ...input }
      setError(null)
      // Optimiste, et une seule mesure par jour : la saisie du jour remplace la précédente.
      setMeasurements((rows) =>
        [...rows.filter((row) => row.measuredOn !== today), entry].sort((a, b) =>
          a.measuredOn.localeCompare(b.measuredOn),
        ),
      )
      try {
        await api.saveMeasurement(entry)
        return true
      } catch {
        setError(SAVE_ERROR)
        return false
      }
    },
    [today],
  )

  const weighIns = latestPerDay(measurements.map((m) => ({ day: m.measuredOn, value: m.weightKg })))

  return {
    loading,
    error,
    measurements,
    weighIns,
    lastWeighIn: weighIns.at(-1) ?? null,
    trendKgPerWeek:
      trendPoints(weighIns, PLATEAU_WEEKS).length >= 2 ? round(weightTrend(weighIns, PLATEAU_WEEKS), 2) : null,
    waist: waistChange(
      measurements.map((m) => ({ day: m.measuredOn, value: m.waistCm })),
      today,
    ),
    save,
    reload,
  }
}
