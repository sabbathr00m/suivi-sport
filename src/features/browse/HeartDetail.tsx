import { useId, useState } from 'react'
import { LineChart, type Point } from '../../charts/LineChart'
import { healthStats } from '../../lib/domain/health'
import type { HealthMetric } from '../../lib/domain/healthMetrics'
import { baselineAt, dailySeries, meanOf, weeklyMeans } from '../../lib/domain/series'
import { addDays, parisDay } from '../../lib/domain/week'
import { formatDayMonth, formatNumber, formatSigned } from '../../lib/format'
import { ExplainButton } from '../explain/ExplainButton'
import { vo2maxShown, type StatTopic } from '../explain/explanations'
import type { HealthData } from '../health/healthApi'
import { useHealth } from '../health/useHealth'
import { DetailLayout } from './DetailLayout'
import { WatchGate } from './WatchGate'
import { domainOf, PERIOD_OPTIONS, PERIOD_SPAN, periodRange, roundTicks, type Period } from './period'

type Props = { date: Date; backLabel?: string; onBack(): void }

const EMPTY = 'Pas de données de la montre sur cette période'
const BASELINE_LABEL = 'habitude (médiane des 28 jours précédents)'
/** La VO2 max se mesure rarement : ses points couvrent toujours six mois. */
const VO2_DAYS = 182
const NOTE =
  'Ces repères comparent vos chiffres à vos propres habitudes. Une fréquence au repos plus haute ou une variabilité plus basse signalent une récupération moins bonne, pas un problème de santé.'

function pointsOf(period: Period, series: { day: string; value: number | null }[]): Point[] {
  return period === '6m' ? weeklyMeans(series).map(({ weekOf, value }) => ({ day: weekOf, value })) : series
}

const ends = (points: Point[]) =>
  points.length > 1
    ? [
        { index: 0, label: formatDayMonth(points[0].day) },
        { index: points.length - 1, label: formatDayMonth(points[points.length - 1].day) },
      ]
    : []

type VitalProps = {
  title: string
  /** Le chiffre expliqué par le « i » du titre ; le coach a déjà ses valeurs, rien n'est transmis. */
  topic: StatTopic
  unit: string
  metric: HealthMetric
  data: HealthData | null
  period: Period
  today: string
}

/** Fréquence au repos ou variabilité : moyenne de la période, courbe et ligne de l'habitude. */
function VitalCard({ title, topic, unit, metric, data, period, today }: VitalProps) {
  const titleId = useId()
  const daily = data?.daily ?? []
  const { from, to } = periodRange(period, today)
  const series = dailySeries(daily, metric, from, to)
  const average = meanOf(series)
  const usual = baselineAt(daily, metric, today)
  const points = pointsOf(period, series)
  const values = points.flatMap((point) => (point.value === null ? [] : [point.value]))
  const domain = domainOf(usual === null ? values : [...values, usual], 2)

  return (
    <section className="carte" aria-labelledby={titleId}>
      {/* Le « i » à côté du titre, pas dedans : la région reste nommée par le titre seul. */}
      <div className="titre-info">
        <h2 id={titleId} className="carte__surtitre">
          {title}
        </h2>
        <ExplainButton topic={topic} />
      </div>
      {average === null ? (
        <p className="detail__vide">{EMPTY}</p>
      ) : (
        <>
          <p className="carte__chiffre-unite">
            <span className="carte__chiffre">{formatNumber(average, 0)}</span>
            <span className="tuile__unite">{unit}</span>
          </p>
          <p className="texte-secondaire">
            {`Moyenne des ${PERIOD_SPAN[period]} · ${usual === null ? 'pas encore d’habitude' : `habitude ${formatNumber(usual, 0)}`}`}
          </p>
          <LineChart
            points={points}
            domain={domain}
            ticks={roundTicks(domain)}
            tone="coeur"
            summary={`${title}, ${PERIOD_SPAN[period]} : ${formatNumber(average, 0)} ${unit} en moyenne${usual === null ? '' : `, habitude ${formatNumber(usual, 0)}`}`}
            baseline={usual === null ? undefined : { value: usual, label: BASELINE_LABEL }}
            xLabels={ends(points)}
            format={(value) => `${formatNumber(value, 0)} ${unit}`}
          />
        </>
      )}
    </section>
  )
}

/** Détail Cœur (conception, §8.4 ; maquette 14:739). */
export function HeartDetail({ date, backLabel = 'Parcourir', onBack }: Props) {
  const today = parisDay(date)
  const health = useHealth(date)
  const { data } = health
  const [period, setPeriod] = useState<Period>('7j')
  const vo2Id = useId()

  const vo2 = data ? healthStats({ ...data, workouts: [] }, addDays(today, -6), today)?.vo2max : undefined
  const vo2Points = dailySeries(data?.daily ?? [], 'vo2max', addDays(today, -(VO2_DAYS - 1)), today)
  const vo2Values = vo2Points.flatMap((point) => (point.value === null ? [] : [point.value]))
  const vo2Domain = domainOf(vo2Values, 1)

  return (
    <DetailLayout
      backLabel={backLabel}
      onBack={onBack}
      icon="coeur"
      tone="coeur"
      title="Cœur"
      periods={PERIOD_OPTIONS}
      period={period}
      onPeriod={setPeriod}
    >
      <WatchGate health={health}>
      <VitalCard title="Fréquence au repos" topic="frequence-repos" unit="bpm" metric="resting_hr" data={data} period={period} today={today} />
      <VitalCard title="Variabilité" topic="variabilite" unit="ms" metric="hrv" data={data} period={period} today={today} />

      <section className="carte" aria-labelledby={vo2Id}>
        <div className="titre-info">
          <h2 id={vo2Id} className="carte__surtitre">
            Forme cardio (VO2 max)
          </h2>
          {/* Le coach ne reçoit pas la VO2 max : la question reprend le chiffre affiché. */}
          <ExplainButton topic="vo2max" shown={vo2?.last == null ? null : vo2maxShown(vo2.last, vo2.delta8Weeks)} />
        </div>
        {vo2?.last == null ? (
          <p className="detail__vide">Pas encore de mesure de VO2 max</p>
        ) : (
          <>
            <p className="carte__chiffre">{formatNumber(vo2.last, 1)}</p>
            {vo2.delta8Weeks !== null && (
              <p className="texte-secondaire">{`${formatSigned(vo2.delta8Weeks, 1)} en 8 semaines`}</p>
            )}
            <LineChart
              points={vo2Points}
              domain={vo2Domain}
              ticks={roundTicks(vo2Domain)}
              tone="coeur"
              summary={`VO2 max sur six mois : ${formatNumber(vo2.last, 1)} à la dernière mesure`}
              pointsOnly
              format={(value) => formatNumber(value, 1)}
            />
          </>
        )}
      </section>

      <p className="note-sante">{NOTE}</p>
      </WatchGate>
    </DetailLayout>
  )
}
