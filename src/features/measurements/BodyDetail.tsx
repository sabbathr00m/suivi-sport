import { useId, useState } from 'react'
import { LineChart, type Point } from '../../charts/LineChart'
import { seriesOf } from '../../lib/domain/series'
import { PLATEAU_WEEKS } from '../../lib/domain/signals'
import { nextWeighInLabel } from '../../lib/domain/today'
import { addDays, parisDay } from '../../lib/domain/week'
import { formatDayMonth, formatNumber, formatShortDay, formatSigned } from '../../lib/format'
import { DetailLayout } from '../browse/DetailLayout'
import { domainOf, roundTicks } from '../browse/period'
import { PrimaryButton, SecondaryButton } from '../../ui/Button'
import { Skeleton } from '../../ui/Skeleton'
import type { Measurement } from './measurementsApi'
import { NewMeasurementSheet } from './NewMeasurementSheet'
import { useMeasurements } from './useMeasurements'

type Props = { date: Date; backLabel?: string; onBack(): void }

type BodyPeriod = '3m' | '6m' | '1a'

const PERIODS: { value: BodyPeriod; label: string }[] = [
  { value: '3m', label: '3 mois' },
  { value: '6m', label: '6 mois' },
  { value: '1a', label: '1 an' },
]
const PERIOD_DAYS: Record<BodyPeriod, number> = { '3m': 91, '6m': 182, '1a': 365 }
const PERIOD_NAME: Record<BodyPeriod, string> = { '3m': '3 mois', '6m': '6 mois', '1a': '1 an' }

const MEASURES: { key: 'armCm' | 'thighCm' | 'chestCm'; label: string }[] = [
  { key: 'armCm', label: 'Bras' },
  { key: 'thighCm', label: 'Cuisse' },
  { key: 'chestCm', label: 'Poitrine' },
]

/** Dates des deux bouts de l'axe : la première et la dernière mesure de la période. */
function ends(points: Point[]): { index: number; label: string }[] {
  const measured = points.flatMap((point, index) => (point.value === null ? [] : [{ index, day: point.day }]))
  if (measured.length < 2) return []
  const [first, last] = [measured[0], measured[measured.length - 1]]
  return [
    { index: first.index, label: formatDayMonth(first.day) },
    { index: last.index, label: formatDayMonth(last.day) },
  ]
}

/** Courbe d'une mesure espacée sur la période : une mesure par jour, reliées par-dessus les jours vides. */
function MeasureChart({ points, unit, summary }: { points: Point[]; unit: string; summary: string }) {
  const values = points.flatMap((point) => (point.value === null ? [] : [point.value]))
  if (values.length === 0) return <p className="texte-secondaire">Pas de mesure sur cette période.</p>
  const domain = domainOf(values, 1)
  // Pas d'étiquette au bout de la courbe : le chiffre de la carte, juste au-dessus, la dit déjà.
  return (
    <LineChart
      points={points}
      domain={domain}
      ticks={roundTicks(domain)}
      tone="corps"
      summary={summary}
      markers
      joinGaps
      xLabels={ends(points)}
      format={(value) => `${formatNumber(value, 1)} ${unit}`}
    />
  )
}

/** Dernière mesure qui porte au moins une mensuration (bras, cuisse, poitrine). */
function lastBodyMeasures(measurements: Measurement[]): Measurement | null {
  return measurements.filter((row) => MEASURES.some(({ key }) => row[key] !== null)).at(-1) ?? null
}

/** Détail Corps (conception, §8.4 ; maquette 14:615). */
export function BodyDetail({ date, backLabel = 'Parcourir', onBack }: Props) {
  const today = parisDay(date)
  const measurements = useMeasurements(date)
  const [period, setPeriod] = useState<BodyPeriod>('3m')
  const [adding, setAdding] = useState(false)
  const weightId = useId()
  const waistId = useId()
  const bodyId = useId()

  const from = addDays(today, -(PERIOD_DAYS[period] - 1))
  const { lastWeighIn, trendKgPerWeek, waist } = measurements
  const waists = measurements.measurements.map((row) => ({ day: row.measuredOn, value: row.waistCm }))
  const body = lastBodyMeasures(measurements.measurements)
  const firstLoad = measurements.loading && measurements.measurements.length === 0
  const loadFailed = measurements.error !== null && measurements.measurements.length === 0 && !measurements.loading

  return (
    <DetailLayout
      backLabel={backLabel}
      onBack={onBack}
      icon="corps"
      tone="corps"
      title="Corps"
      // Un choix de période seulement quand il y a des mesures à comparer.
      periods={measurements.measurements.length > 0 ? PERIODS : undefined}
      period={period}
      onPeriod={setPeriod}
    >
      {firstLoad ? (
        <div className="carte" aria-busy="true">
          <Skeleton lines={3} />
        </div>
      ) : loadFailed ? (
        <div className="carte detail__vide">
          <p role="alert">{measurements.error}</p>
          <SecondaryButton onClick={measurements.reload}>Réessayer</SecondaryButton>
        </div>
      ) : (
        <>
          {lastWeighIn ? (
            <section className="carte" aria-labelledby={weightId}>
              <h2 id={weightId} className="carte__surtitre">
                Dernière pesée
              </h2>
              <p className="carte__chiffre-unite">
                <span className="carte__chiffre">{formatNumber(lastWeighIn.value, 1)}</span>
                <span className="tuile__unite">kg</span>
              </p>
              <p className="texte-secondaire">
                {`Pesée du ${formatShortDay(lastWeighIn.day)}`}
                {trendKgPerWeek !== null &&
                  ` · ${formatSigned(trendKgPerWeek, 1)} kg par semaine sur ${PLATEAU_WEEKS} semaines`}
              </p>
              <MeasureChart
                points={seriesOf(measurements.weighIns, from, today)}
                unit="kg"
                summary={`Poids sur ${PERIOD_NAME[period]} : ${formatNumber(lastWeighIn.value, 1)} kg à la dernière pesée`}
              />
            </section>
          ) : (
            <div className="carte">
              <h2 className="carte__titre-seul">Pas encore de pesée</h2>
              <p className="carte__phrase">
                Poids et tour de taille, une fois par semaine : la courbe et la tendance apparaîtront ici.
              </p>
            </div>
          )}

          {waist.lastCm !== null && (
            <section className="carte" aria-labelledby={waistId}>
              <h2 id={waistId} className="carte__surtitre">
                Tour de taille
              </h2>
              <p className="carte__chiffre-unite">
                <span className="carte__chiffre">{formatNumber(waist.lastCm, 1)}</span>
                <span className="tuile__unite">cm</span>
              </p>
              {waist.deltaCm4Weeks !== null && (
                <p className="texte-secondaire">{`${formatSigned(waist.deltaCm4Weeks, 1)} cm en 4 semaines`}</p>
              )}
              <MeasureChart
                points={seriesOf(waists, from, today)}
                unit="cm"
                summary={`Tour de taille sur ${PERIOD_NAME[period]} : ${formatNumber(waist.lastCm, 1)} cm à la dernière mesure`}
              />
            </section>
          )}

          {body && (
            <section className="carte" aria-labelledby={bodyId}>
              <div className="carte__entete">
                <h2 id={bodyId} className="carte__titre-seul">
                  Mensurations
                </h2>
                <span className="texte-secondaire">{`le ${formatShortDay(body.measuredOn)}`}</span>
              </div>
              <table className="mensurations">
                <tbody>
                  {MEASURES.map(({ key, label }) => (
                    <tr key={key}>
                      <th scope="row">{label}</th>
                      <td>{body[key] === null ? '—' : `${formatNumber(body[key], 1)} cm`}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          )}

          {measurements.error !== null && !loadFailed && (
            <p role="alert" className="message-erreur">
              {measurements.error}
            </p>
          )}
          <p className="prochaine-pesee">{`Prochaine pesée : ${nextWeighInLabel(lastWeighIn?.day ?? null, today)}`}</p>
        </>
      )}

      <PrimaryButton onClick={() => setAdding(true)}>Nouvelle mesure</PrimaryButton>
      {adding && <NewMeasurementSheet date={date} onSave={measurements.save} onClose={() => setAdding(false)} />}
    </DetailLayout>
  )
}
