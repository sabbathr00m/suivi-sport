import { useId, useState } from 'react'
import { BarChart, type Bar } from '../../charts/BarChart'
import { STEPS_TARGET } from '../../lib/domain/health'
import { DAY_ACTIVITY_METRICS, type HealthMetric } from '../../lib/domain/healthMetrics'
import { dailySeries, lastDayWith, meanOf, weeklyMeans } from '../../lib/domain/series'
import { dayWord } from '../../lib/domain/today'
import { addDays, isoWeekday, parisDay } from '../../lib/domain/week'
import { formatCount, formatDayMonth, formatNumber, formatShortDay, formatWeekRange, weekdayName } from '../../lib/format'
import { StatTile } from '../../ui/StatTile'
import { WEEKDAY_LETTERS } from '../../ui/weekdays'
import { useHealth } from '../health/useHealth'
import { DetailLayout } from './DetailLayout'
import { WatchGate } from './WatchGate'
import { niceMax, PERIOD_OPTIONS, PERIOD_SPAN, periodRange, ticksUpTo, type Period } from './period'

type Props = { date: Date; backLabel?: string; onBack(): void }

const EMPTY = 'Pas de données de la montre sur cette période'

function barsOf(period: Period, series: { day: string; value: number | null }[], today: string): Bar[] {
  if (period === '6m') {
    return weeklyMeans(series).map(({ weekOf, value }) => ({
      key: weekOf,
      label: formatShortDay(weekOf),
      value,
      display: value === null ? 'pas de mesure' : `${formatCount(value)} pas par jour`,
      detail: `semaine du ${formatDayMonth(weekOf)}`,
    }))
  }
  return series.map(({ day, value }) => ({
    key: day,
    label: period === '7j' ? WEEKDAY_LETTERS[isoWeekday(day) - 1] : String(Number(day.slice(8))),
    value,
    // La journée en cours n'est pas finie : sa colonne passe en retrait.
    muted: day === today,
    display: value === null ? 'pas de mesure' : `${formatCount(value)} pas`,
    detail: `${weekdayName(day)} ${formatDayMonth(day)}`,
  }))
}

/** Détail Activité (conception, §8.4) : même patron que Sommeil pour les pas, puis les chiffres du jour. */
export function ActivityDetail({ date, backLabel = 'Parcourir', onBack }: Props) {
  const today = parisDay(date)
  const health = useHealth(date)
  const { data } = health
  const [period, setPeriod] = useState<Period>('7j')
  const todayId = useId()

  const daily = data?.daily ?? []
  const { from, to } = periodRange(period, today)
  const series = dailySeries(daily, 'steps', from, to)
  // La moyenne ne porte que sur les jours finis.
  const average = meanOf(dailySeries(daily, 'steps', from, addDays(to, -1)))
  const bars = barsOf(period, series, today)
  const max = niceMax(
    bars.map((bar) => bar.value),
    [STEPS_TARGET],
    5000,
  )
  const measured = series.some((entry) => entry.value !== null)
  // La journée en cours peut ne pas être encore arrivée (avant le premier envoi du jour) : la dernière
  // journée reçue cette semaine, nommée ; aujourd'hui quand rien n'est arrivé depuis une semaine.
  const day = lastDayWith(daily, DAY_ACTIVITY_METRICS, addDays(today, -6), today) ?? today
  const dayTitle = dayWord(day, today)
  const dayValue = (metric: HealthMetric) =>
    daily.filter((entry) => entry.day === day && entry.metric === metric).at(-1)?.value ?? null
  const tile = (metric: HealthMetric, digits: number) => {
    const value = dayValue(metric)
    return value === null ? { value: '—', known: false } : { value: formatNumber(value, digits), known: true }
  }
  const distance = tile('distance_km', 1)
  const exercise = tile('exercise_min', 0)
  const stand = tile('stand_hours', 0)
  const flights = tile('flights', 0)

  return (
    <DetailLayout
      backLabel={backLabel}
      onBack={onBack}
      icon="activite"
      tone="activite"
      title="Activité"
      periods={PERIOD_OPTIONS}
      period={period}
      onPeriod={setPeriod}
    >
      <WatchGate health={health}>
      {!measured ? (
        <p className="carte detail__vide">{EMPTY}</p>
      ) : (
        <>
          <div className="heros">
            <p className="heros__libelle">Pas par jour en moyenne</p>
            <p className="heros__valeur">{average === null ? '—' : formatCount(average)}</p>
            <p className="heros__periode">{formatWeekRange(from, to)}</p>
          </div>
          <section className="carte" aria-label="Pas">
            <BarChart
              bars={bars}
              max={max}
              ticks={ticksUpTo(max, 5000, (value) => formatCount(value))}
              references={[{ value: STEPS_TARGET, label: `objectif ${formatCount(STEPS_TARGET)}`, strong: true }]}
              tone="activite"
              summary={`Pas des ${PERIOD_SPAN[period]}${average === null ? '' : ` : ${formatCount(average)} par jour en moyenne`}, objectif ${formatCount(STEPS_TARGET)}`}
            />
          </section>
        </>
      )}

      <section className="carte" aria-labelledby={todayId}>
        <h2 id={todayId} className="carte__titre-seul">
          {`${dayTitle[0].toUpperCase()}${dayTitle.slice(1)}`}
        </h2>
        <div className="tuiles">
          <StatTile icon="activite" tone="activite" label="Distance" value={distance.value} unit={distance.known ? 'km' : undefined} />
          <StatTile icon="activite" tone="activite" label="Minutes d’exercice" value={exercise.value} unit={exercise.known ? 'min' : undefined} />
          <StatTile icon="activite" tone="activite" label="Heures debout" value={stand.value} unit={stand.known ? 'h' : undefined} />
          <StatTile icon="activite" tone="activite" label="Étages" value={flights.value} />
        </div>
      </section>
      </WatchGate>
    </DetailLayout>
  )
}
