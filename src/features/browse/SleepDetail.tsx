import { useId, useState } from 'react'
import { BarChart, type Bar } from '../../charts/BarChart'
import { SegmentedBar } from '../../charts/SegmentedBar'
import { meanOf, weeklyMeans } from '../../lib/domain/series'
import {
  meanClock,
  nightSeries,
  sleepSummary,
  SLEEP_TARGET_HOURS,
  stagesOf,
  type SleepNight,
  type StageKey,
} from '../../lib/domain/sleep'
import { SHORT_NIGHT_HOURS } from '../../lib/domain/health'
import { addDays, isoWeekday, parisDay } from '../../lib/domain/week'
import {
  formatDayMonth,
  formatHourMinute,
  formatHours,
  formatMinutes,
  formatShortDay,
  formatWeekRange,
  weekdayName,
} from '../../lib/format'
import { WEEKDAY_LETTERS } from '../../ui/weekdays'
import { ExplainButton } from '../explain/ExplainButton'
import { useHealth } from '../health/useHealth'
import { DetailLayout } from './DetailLayout'
import { WatchGate } from './WatchGate'
import { niceMax, PERIOD_OPTIONS, PERIOD_SPAN, periodRange, ticksUpTo, type Period } from './period'

type Props = { date: Date; backLabel?: string; onBack(): void }

const STAGE_LABEL: Record<StageKey, string> = { eveil: 'Éveil', paradoxal: 'Paradoxal', leger: 'Léger', profond: 'Profond' }
const EMPTY = 'Pas de données de la montre sur cette période'

function barsOf(period: Period, series: { day: string; value: number | null }[]): Bar[] {
  if (period === '6m') {
    return weeklyMeans(series).map(({ weekOf, value }) => ({
      key: weekOf,
      label: formatShortDay(weekOf),
      value,
      display: value === null ? 'pas de mesure' : `${formatHours(value)} par nuit`,
      detail: `semaine du ${formatDayMonth(weekOf)}`,
    }))
  }
  return series.map(({ day, value }) => ({
    key: day,
    label: period === '7j' ? WEEKDAY_LETTERS[isoWeekday(day) - 1] : String(Number(day.slice(8))),
    value,
    display: value === null ? 'pas de mesure' : formatHours(value),
    detail: `nuit du ${weekdayName(day)} ${formatDayMonth(day)}`,
  }))
}

/** Détail Sommeil (conception, §8.4 ; maquette 9:291). */
export function SleepDetail({ date, backLabel = 'Parcourir', onBack }: Props) {
  const today = parisDay(date)
  const health = useHealth(date)
  const { data } = health
  const [period, setPeriod] = useState<Period>('7j')
  const lastNightId = useId()
  const timesId = useId()

  const nights = data?.nights ?? []
  const { from, to } = periodRange(period, today)
  const series = nightSeries(nights, from, to)
  const average = meanOf(series)
  const bars = barsOf(period, series)
  const max = niceMax(
    bars.map((bar) => bar.value),
    [SLEEP_TARGET_HOURS, SHORT_NIGHT_HOURS],
    3,
  )
  const summary = sleepSummary(nights, from, to)
  const inPeriod = nights.filter((night) => night.night >= from && night.night <= to)
  // La montre n'envoie souvent que les nuits passées : la dernière nuit reçue cette semaine,
  // datée quand ce n'est pas celle qui vient de finir (une nuit porte le jour du réveil).
  const lastNight = nights
    .filter((night) => night.night >= addDays(today, -6) && night.night <= today)
    .reduce<SleepNight | null>((latest, night) => (latest === null || night.night > latest.night ? night : latest), null)
  const lastNightTitle =
    lastNight === null || lastNight.night === today
      ? 'Nuit dernière'
      : `Nuit ${formatWeekRange(addDays(lastNight.night, -1), lastNight.night)}`
  const stages = lastNight ? stagesOf(lastNight) : null
  const bedtime = meanClock(inPeriod.map((night) => night.start))
  const wakeTime = meanClock(inPeriod.map((night) => night.end))

  // Explication de chaque chiffre (11/12/2026) : le coach reçoit la durée des nuits, pas leurs phases
  // ni leurs horaires ; ces deux « i » transmettent donc ce qui est affiché, en minuscule après
  // « Titre : » dans la question. Une nuit sans phases s'explique comme le sommeil, sans chiffre.
  const stagesShown =
    lastNight && stages
      ? `${lastNightTitle[0].toLowerCase()}${lastNightTitle.slice(1)}, ${formatHours(lastNight.asleepH)} endormi (${stages
          .map((stage) => `${STAGE_LABEL[stage.key].toLowerCase()} ${formatMinutes(stage.minutes)}`)
          .join(', ')})`
      : null
  const clocks = [
    ...(bedtime === null ? [] : [`coucher ${formatHourMinute(bedtime)}`]),
    ...(wakeTime === null ? [] : [`lever ${formatHourMinute(wakeTime)}`]),
  ]
  const timesShown = clocks.length > 0 ? `${clocks.join(', ')}, ${formatWeekRange(from, to)}` : null

  return (
    <DetailLayout
      backLabel={backLabel}
      onBack={onBack}
      icon="sommeil"
      tone="sommeil"
      title="Sommeil"
      periods={PERIOD_OPTIONS}
      period={period}
      onPeriod={setPeriod}
    >
      <WatchGate health={health}>
      {average === null ? (
        <p className="carte detail__vide">{EMPTY}</p>
      ) : (
        <>
          <div className="heros">
            <div className="titre-info">
              <p className="heros__libelle">Moyenne par nuit</p>
              <ExplainButton topic="sommeil" />
            </div>
            <p className="heros__valeur">{formatHours(average)}</p>
            <p className="heros__periode">{formatWeekRange(from, to)}</p>
          </div>
          <section className="carte" aria-label="Nuits">
            <BarChart
              bars={bars}
              max={max}
              ticks={ticksUpTo(max, 3, (value) => `${value} h`)}
              references={[
                { value: SLEEP_TARGET_HOURS, label: `objectif ${SLEEP_TARGET_HOURS} h`, strong: true },
                { value: SHORT_NIGHT_HOURS, label: 'nuit courte' },
              ]}
              tone="sommeil"
              summary={`Sommeil des ${PERIOD_SPAN[period]} : ${formatHours(average)} par nuit en moyenne, objectif ${SLEEP_TARGET_HOURS} h`}
            />
          </section>
          {summary && (
            <section className="carte" aria-label="Synthèse">
              <h2 className="carte__titre-seul">{summary.title}</h2>
              <p className="carte__phrase">{summary.sentence}</p>
            </section>
          )}
        </>
      )}

      {lastNight && (
        <section className="carte" aria-labelledby={lastNightId}>
          <div className="carte__entete">
            <div className="titre-info">
              <h2 id={lastNightId} className="carte__titre-seul">
                {lastNightTitle}
              </h2>
              <ExplainButton topic={stages ? 'phases-sommeil' : 'sommeil'} shown={stagesShown} />
            </div>
            <span className="texte-secondaire">{formatHours(lastNight.asleepH)} endormi</span>
          </div>
          {stages && (
            <>
              <SegmentedBar
                summary={`Phases de la ${lastNightTitle[0].toLowerCase()}${lastNightTitle.slice(1)} : ${formatHours(lastNight.asleepH)}`}
                parts={stages.map((stage) => ({
                  key: stage.key,
                  label: STAGE_LABEL[stage.key],
                  minutes: stage.minutes,
                  display: formatMinutes(stage.minutes),
                  color: `var(--sommeil-${stage.key})`,
                }))}
              />
              <table className="phases">
                <tbody>
                  {stages.map((stage) => (
                    <tr key={stage.key}>
                      <th scope="row">
                        <span className="phases__pastille" style={{ background: `var(--sommeil-${stage.key})` }} />
                        {STAGE_LABEL[stage.key]}
                      </th>
                      <td className="phases__duree">{formatMinutes(stage.minutes)}</td>
                      <td className="phases__part">{Math.round(stage.share * 100)} %</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          )}
        </section>
      )}

      {inPeriod.length > 0 && (
        <section className="carte" aria-labelledby={timesId}>
          <div className="titre-info">
            <h2 id={timesId} className="carte__titre-seul">
              Horaires moyens
            </h2>
            <ExplainButton topic="horaires-sommeil" shown={timesShown} />
          </div>
          <div className="tuiles">
            <div className="tuile">
              <span className="tuile__libelle">Coucher</span>
              <p className="tuile__valeur">{bedtime === null ? '—' : formatHourMinute(bedtime)}</p>
            </div>
            <div className="tuile">
              <span className="tuile__libelle">Lever</span>
              <p className="tuile__valeur">{wakeTime === null ? '—' : formatHourMinute(wakeTime)}</p>
            </div>
          </div>
        </section>
      )}
      </WatchGate>
    </DetailLayout>
  )
}
