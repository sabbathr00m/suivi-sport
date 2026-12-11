import { useId, useState } from 'react'
import { LineChart, type Point } from '../../charts/LineChart'
import { seriesOf } from '../../lib/domain/series'
import { PLATEAU_WEEKS } from '../../lib/domain/signals'
import { dayWord, nextMeasureLine } from '../../lib/domain/today'
import { addDays, daysBetween, parisDay } from '../../lib/domain/week'
import { movingAverage, type DayPoint } from '../../lib/domain/weight'
import { formatDayMonth, formatNumber, formatShortDay, formatSigned } from '../../lib/format'
import { DetailLayout } from '../browse/DetailLayout'
import { ExplainButton } from '../explain/ExplainButton'
import { domainOf, roundTicks } from '../browse/period'
import { PrimaryButton, SecondaryButton } from '../../ui/Button'
import { Skeleton } from '../../ui/Skeleton'
import type { Measurement } from './measurementsApi'
import { NewMeasurementSheet } from './NewMeasurementSheet'
import { LOAD_ERROR, useMeasurements } from './useMeasurements'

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

/** Jours repris dans le tableau « Matin et soir » : les 7 derniers, aujourd'hui compris. */
const RECENT_DAYS = 7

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

/**
 * Des mesures espacées, un jour sur trois au plus entre la première et la dernière (une par
 * semaine) : chacune se marque. Une pesée par jour se lit comme une courbe (11/12/2026).
 */
function spaced(points: Point[]): boolean {
  const measured = points.flatMap((point, index) => (point.value === null ? [] : [index]))
  if (measured.length < 2) return true
  return measured.length * 3 <= measured[measured.length - 1] - measured[0] + 1
}

/** Courbe d'une mesure sur la période : une valeur par jour mesuré, reliées par-dessus les jours vides. */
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
      markers={spaced(points)}
      joinGaps
      xLabels={ends(points)}
      format={(value) => `${formatNumber(value, 1)} ${unit}`}
    />
  )
}

/**
 * Pesées du matin et du soir des 7 derniers jours, du plus récent au plus ancien ; un jour sans
 * pesée n'y figure pas, un jour postérieur à celui de l'app non plus (11/12/2026).
 */
function morningAndEvening(mornings: DayPoint[], evenings: DayPoint[], today: string) {
  const recent = (day: string) => {
    const age = daysBetween(day, today)
    return age >= 0 && age < RECENT_DAYS
  }
  const rows = new Map<string, { morning: number | null; evening: number | null }>()
  for (const { day, value } of mornings) if (recent(day)) rows.set(day, { morning: value, evening: null })
  for (const { day, value } of evenings) {
    if (recent(day)) rows.set(day, { morning: rows.get(day)?.morning ?? null, evening: value })
  }
  return [...rows.entries()]
    .map(([day, pair]) => ({ day, ...pair }))
    .sort((a, b) => b.day.localeCompare(a.day))
}

/** Joint un nombre à son unité : l'unité ne commence jamais une ligne (comme en production). */
const NBSP = '\u00a0'

/** Un poids du tableau « Matin et soir » : le nombre seul, l'unité est dans l'en-tête de colonne. */
const kilos = (value: number | null) => (value === null ? '—' : formatNumber(value, 1))
const capitalize = (word: string) => `${word.charAt(0).toUpperCase()}${word.slice(1)}`

/** Dernière mesure qui porte au moins une mensuration (bras, cuisse, poitrine). */
function lastBodyMeasures(measurements: Measurement[]): Measurement | null {
  return measurements.filter((row) => MEASURES.some(({ key }) => row[key] !== null)).at(-1) ?? null
}

/**
 * Les mensurations telles qu'affichées, pour la question proposée au coach : il ne les reçoit pas
 * dans ses données (« bras 36 cm, cuisse 58 cm, le 23/11 »).
 */
function shownBodyMeasures(body: Measurement): string {
  const values = MEASURES.flatMap(({ key, label }) => {
    const value = body[key]
    return value === null ? [] : [`${label.toLowerCase()} ${formatNumber(value, 1)}${NBSP}cm`]
  })
  return `${values.join(', ')}, le ${formatShortDay(body.measuredOn)}`
}

/** Détail Corps (conception, §8.4 ; maquette 14:615). */
export function BodyDetail({ date, backLabel = 'Parcourir', onBack }: Props) {
  const today = parisDay(date)
  const measurements = useMeasurements(date)
  const [period, setPeriod] = useState<BodyPeriod>('3m')
  const [adding, setAdding] = useState(false)
  const weightId = useId()
  const waistId = useId()
  const pairsId = useId()
  const bodyId = useId()

  const from = addDays(today, -(PERIOD_DAYS[period] - 1))
  const { lastWeighIn, trendKgPerWeek, waist } = measurements
  // La courbe du poids trace la moyenne glissante sur 7 jours des poids du matin, celle que lit la
  // tendance : pas d'écart d'un jour à l'autre, qui est du bruit (conception, décision 7). Calculée
  // sur toute la série, pour que le début de la période ait sa semaine.
  const smoothed = movingAverage(measurements.weighIns, 7)
  const lastSmoothed = smoothed.at(-1) ?? null
  const pairs = morningAndEvening(measurements.weighIns, measurements.evenings, today)
  const body = lastBodyMeasures(measurements.measurements)
  // Le poids peut arriver seul d'Apple Santé : « rien n'est mesuré » se lit sur toutes les séries
  // affichées. Pas sur `count`, qui ignore une saisie non enregistrée : elle s'affiche pourtant,
  // avec son message, même sur un écran qui n'a rien pu lire (relecture du 11/12/2026).
  const shown = measurements.measurements.length + measurements.weighIns.length + measurements.evenings.length
  const firstLoad = measurements.loading && shown === 0
  // Sans lecture réussie, les séries ne portent que les saisies de cet écran : la lecture ratée reste
  // signalée, avec « Réessayer ». De même quand une relecture ratée n'a rien d'autre à montrer. Rien
  // n'affirme alors qu'une mesure manque, ni quand vient la prochaine.
  const unread = !measurements.loaded
  const loadFailed = !measurements.loading && (unread || (shown === 0 && measurements.error === LOAD_ERROR))
  const unknown = unread || loadFailed

  return (
    <DetailLayout
      backLabel={backLabel}
      onBack={onBack}
      icon="corps"
      tone="corps"
      title="Corps"
      // Un choix de période seulement quand il y a des mesures à comparer.
      periods={shown > 0 && !unknown ? PERIODS : undefined}
      period={period}
      onPeriod={setPeriod}
    >
      {firstLoad ? (
        <div className="carte" aria-busy="true">
          <Skeleton lines={3} />
        </div>
      ) : (
        <>
          {loadFailed && (
            <div className="carte detail__vide">
              <p role="alert">{LOAD_ERROR}</p>
              <SecondaryButton onClick={measurements.reload}>Réessayer</SecondaryButton>
            </div>
          )}
          {lastWeighIn && lastSmoothed ? (
            <section className="carte" aria-labelledby={weightId}>
              {/* Le « i » à côté du titre, pas dedans : la région reste nommée par le titre seul. Le
                  coach reçoit déjà les pesées et le tour de taille : la question seule (11/12/2026). */}
              <div className="titre-info">
                <h2 id={weightId} className="carte__surtitre">
                  Poids du matin
                </h2>
                <ExplainButton topic="poids" />
              </div>
              <p className="carte__chiffre-unite">
                <span className="carte__chiffre">{formatNumber(lastWeighIn.value, 1)}</span>
                <span className="tuile__unite">kg</span>
              </p>
              <p className="texte-secondaire">
                {`Pesée du ${formatShortDay(lastWeighIn.day)}`}
                {trendKgPerWeek !== null &&
                  ` · ${formatSigned(trendKgPerWeek, 1)}${NBSP}kg par semaine sur ${PLATEAU_WEEKS}${NBSP}semaines`}
              </p>
              <MeasureChart
                points={seriesOf(smoothed, from, today)}
                unit="kg"
                summary={`Poids du matin sur ${PERIOD_NAME[period]}, moyenne sur 7 jours : ${formatNumber(lastSmoothed.value, 1)} kg à la dernière pesée`}
              />
            </section>
          ) : !unknown ? (
            <div className="carte">
              <h2 className="carte__titre-seul">
                {measurements.evenings.length > 0 ? 'Pas encore de pesée du matin' : 'Pas encore de pesée'}
              </h2>
              <p className="carte__phrase">
                Le poids du matin arrive de la balance par Apple Santé, ou se saisit avec « Nouvelle mesure » : la
                courbe et la tendance apparaîtront ici.
              </p>
            </div>
          ) : null}

          {pairs.some((pair) => pair.evening !== null) && (
            <section className="carte" aria-labelledby={pairsId}>
              <h2 id={pairsId} className="carte__titre-seul">
                Matin et soir
              </h2>
              <table className="mensurations pesees">
                <thead>
                  <tr>
                    <th scope="col">Jour</th>
                    <th scope="col">Matin (kg)</th>
                    <th scope="col">Soir (kg)</th>
                  </tr>
                </thead>
                <tbody>
                  {pairs.map((pair) => (
                    <tr key={pair.day}>
                      <th scope="row">{capitalize(dayWord(pair.day, today))}</th>
                      <td>{kilos(pair.morning)}</td>
                      <td>{kilos(pair.evening)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="texte-secondaire">
                La tendance suit le poids du matin : la première pesée de la balance avant midi, ou votre dernière
                saisie à la main de la matinée. Le soir, le poids varie avec les repas et la journée : il est là pour
                information.
              </p>
            </section>
          )}

          {waist.lastCm !== null && (
            <section className="carte" aria-labelledby={waistId}>
              <div className="titre-info">
                <h2 id={waistId} className="carte__surtitre">
                  Tour de taille
                </h2>
                <ExplainButton topic="tour-de-taille" />
              </div>
              <p className="carte__chiffre-unite">
                <span className="carte__chiffre">{formatNumber(waist.lastCm, 1)}</span>
                <span className="tuile__unite">cm</span>
              </p>
              {waist.deltaCm4Weeks !== null && (
                <p className="texte-secondaire">{`${formatSigned(waist.deltaCm4Weeks, 1)}${NBSP}cm en 4${NBSP}semaines`}</p>
              )}
              <MeasureChart
                points={seriesOf(measurements.waists, from, today)}
                unit="cm"
                summary={`Tour de taille sur ${PERIOD_NAME[period]} : ${formatNumber(waist.lastCm, 1)} cm à la dernière mesure`}
              />
            </section>
          )}

          {body && (
            <section className="carte" aria-labelledby={bodyId}>
              <div className="carte__entete">
                <div className="titre-info">
                  <h2 id={bodyId} className="carte__titre-seul">
                    Mensurations
                  </h2>
                  <ExplainButton topic="mensurations" shown={shownBodyMeasures(body)} />
                </div>
                <span className="texte-secondaire">{`le ${formatShortDay(body.measuredOn)}`}</span>
              </div>
              <table className="mensurations">
                <tbody>
                  {MEASURES.map(({ key, label }) => (
                    <tr key={key}>
                      <th scope="row">{label}</th>
                      <td>{body[key] === null ? '—' : `${formatNumber(body[key], 1)}${NBSP}cm`}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          )}

          {measurements.error !== null && !(unknown && measurements.error === LOAD_ERROR) && (
            <p role="alert" className="message-erreur">
              {measurements.error}
            </p>
          )}
          {!unknown && (
            <p className="prochaine-pesee">
              {nextMeasureLine({
                today,
                lastWeighIn: measurements.lastWeighInDay,
                lastWaist: measurements.lastWaistDay,
                lastScaleDay: measurements.lastScaleDay,
              })}
            </p>
          )}
        </>
      )}

      <PrimaryButton onClick={() => setAdding(true)}>Nouvelle mesure</PrimaryButton>
      {adding && <NewMeasurementSheet date={date} onSave={measurements.save} onClose={() => setAdding(false)} />}
    </DetailLayout>
  )
}
