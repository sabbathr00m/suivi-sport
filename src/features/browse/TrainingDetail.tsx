import { useCallback, useEffect, useId, useState } from 'react'
import { BarChart, type Bar } from '../../charts/BarChart'
import { LineChart, type Point } from '../../charts/LineChart'
import { DUMBBELL_EQUIPMENT } from '../../lib/domain/progression'
import { seriesOf } from '../../lib/domain/series'
import { loadPoints, sessionsPerWeek } from '../../lib/domain/training'
import { addDays, isoWeekday, parisDay } from '../../lib/domain/week'
import { formatDayLong, formatDayMonth, formatNumber, formatShortDay } from '../../lib/format'
import { SecondaryButton } from '../../ui/Button'
import { Skeleton } from '../../ui/Skeleton'
import { ExplainButton } from '../explain/ExplainButton'
import { summarizeHistory, type PastSet } from '../session/history'
import { fetchTrainingHistory, type TrainingHistory } from '../session/sessionApi'
import { useProgram } from '../session/useProgram'
import { DetailLayout } from './DetailLayout'
import { domainOf, roundTicks } from './period'

type Props = { date: Date; backLabel?: string; onBack(): void }

const EMPTY = 'Vos charges apparaîtront après votre première séance.'
const LOAD_ERROR = 'Les charges n’ont pas pu être lues.'

type Reading = { loading: boolean; error: boolean; history: TrainingHistory | null }

/** Séries depuis `since`, relues sur « Réessayer ». */
function useTrainingHistory(since: string): Reading & { reload(): void } {
  const [reading, setReading] = useState<Reading>({ loading: true, error: false, history: null })
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let active = true
    fetchTrainingHistory(since).then(
      (history) => {
        if (active) setReading({ loading: false, error: false, history })
      },
      () => {
        if (active) setReading((current) => ({ ...current, loading: false, error: true }))
      },
    )
    return () => {
      active = false
    }
  }, [since, attempt])

  return { ...reading, reload: useCallback(() => setAttempt((count) => count + 1), []) }
}

/** « 4 × 10 à 82,5 kg », « 3 séries de 8 à 10 répétitions, 12 kg par haltère ». */
function sessionLine(sets: PastSet[], dumbbells: boolean): string {
  const reps = sets.map((set) => set.reps)
  const [low, high] = [Math.min(...reps), Math.max(...reps)]
  const load = Math.max(...sets.map((set) => set.loadKg ?? 0))
  const weight = `${formatNumber(load)} kg${dumbbells ? ' par haltère' : ''}`
  return low === high ? `${sets.length} × ${low} à ${weight}` : `${sets.length} séries de ${low} à ${high} répétitions, ${weight}`
}

const ends = (points: Point[]) => {
  const measured = points.flatMap((point, index) => (point.value === null ? [] : [{ index, day: point.day }]))
  if (measured.length < 2) return []
  const [first, last] = [measured[0], measured[measured.length - 1]]
  return [
    { index: first.index, label: formatDayMonth(first.day) },
    { index: last.index, label: formatDayMonth(last.day) },
  ]
}

/** Un exercice : la courbe de sa charge (une par séance) et le résumé de sa dernière séance. */
function ExerciseCard({ name, points, last }: { name: string; points: Point[]; last: string }) {
  const titleId = useId()
  const values = points.flatMap((point) => (point.value === null ? [] : [point.value]))
  const domain = domainOf(values, 2)
  return (
    <section className="carte exercice-charge" aria-labelledby={titleId}>
      <h3 id={titleId} className="carte__titre-seul">
        {name}
      </h3>
      <LineChart
        points={points}
        domain={domain}
        ticks={roundTicks(domain)}
        tone="seance"
        summary={`${name} : ${formatNumber(values[values.length - 1])} kg à la dernière séance`}
        markers
        joinGaps
        xLabels={ends(points)}
        format={(value) => `${formatNumber(value)} kg`}
      />
      <p className="texte-secondaire">{last}</p>
    </section>
  )
}

/** Détail Entraînement (conception, §8.4, non maquetté) : séances par semaine, puis charges par exercice. */
export function TrainingDetail({ date, backLabel = 'Parcourir', onBack }: Props) {
  const today = parisDay(date)
  const program = useProgram()
  const weekdays = [...new Set(program.days.map((day) => day.weekday))]
  const weeks = sessionsPerWeek(program.sessions, weekdays, today)
  const since = weeks[0].weekOf
  const reading = useTrainingHistory(since)
  const weeksId = useId()
  const loadsId = useId()

  const currentMonday = addDays(today, 1 - isoWeekday(today))
  const bars: Bar[] = weeks.map((week) => ({
    key: week.weekOf,
    label: formatShortDay(week.weekOf),
    value: week.done,
    // La semaine en cours n'est pas finie : sa colonne passe en retrait.
    muted: week.weekOf === currentMonday,
    display: `${week.done} sur ${week.planned}`,
    detail: `semaine du ${formatDayMonth(week.weekOf)}`,
  }))
  const top = Math.max(4, ...weeks.map((week) => Math.max(week.done, week.planned)))

  const history = reading.history
  const loads = history ? summarizeHistory(history.sets, {}) : {}
  const exercises = Object.keys(loads)
    .map((id) => {
      const sets = history?.sets.filter((set) => set.exerciseId === id && set.loadKg !== null) ?? []
      const lastDay = loads[id].at(-1)!.day
      const lastSets = sets.filter((set) => set.sessionDate === lastDay)
      return {
        id,
        name: history?.names[id] ?? 'Exercice',
        points: seriesOf(loadPoints(loads[id]), since, today),
        last: `${formatDayLong(lastDay)} · ${sessionLine(lastSets, history?.equipment[id] === DUMBBELL_EQUIPMENT)}`,
      }
    })
    .sort((a, b) => a.name.localeCompare(b.name, 'fr'))

  const loading = program.loading || reading.loading
  const nothingYet = program.sessions.length === 0 && exercises.length === 0

  return (
    <DetailLayout backLabel={backLabel} onBack={onBack} icon="seance" tone="seance" title="Entraînement">
      {loading && !history ? (
        <div className="carte" aria-busy="true">
          <Skeleton lines={4} />
        </div>
      ) : (reading.error && !history) || program.error ? (
        // Sans séances ni charges lues, l'état vide mentirait : on le dit, et on propose de relire.
        <div className="carte detail__vide">
          <p role="alert">{LOAD_ERROR}</p>
          <SecondaryButton
            onClick={() => {
              reading.reload()
              program.reload()
            }}
          >
            Réessayer
          </SecondaryButton>
        </div>
      ) : nothingYet ? (
        <p className="carte detail__vide">{EMPTY}</p>
      ) : (
        <>
          <section className="carte" aria-labelledby={weeksId}>
            {/* Le « i » à côté du titre, pas dedans : la région reste nommée par le titre seul. Le
                coach reçoit déjà les séances et les charges : la question seule (11/12/2026). */}
            <div className="titre-info">
              <h2 id={weeksId} className="carte__titre-seul">
                Séances par semaine
              </h2>
              <ExplainButton topic="seances-semaine" />
            </div>
            <BarChart
              bars={bars}
              max={top}
              ticks={[0, 2, 4, 6, 8].filter((value) => value <= top).map((value) => ({ value, label: String(value) }))}
              tone="seance"
              summary="Séances faites par semaine, sur 8 semaines"
            />
          </section>
          <section className="section-detail" aria-labelledby={loadsId}>
            <div className="titre-info">
              <h2 id={loadsId} className="section-detail__titre">
                Charges par exercice
              </h2>
              <ExplainButton topic="charges" />
            </div>
            {exercises.length === 0 ? (
              <p className="carte detail__vide">{EMPTY}</p>
            ) : (
              exercises.map((exercise) => (
                <ExerciseCard key={exercise.id} name={exercise.name} points={exercise.points} last={exercise.last} />
              ))
            )}
          </section>
        </>
      )}
    </DetailLayout>
  )
}
