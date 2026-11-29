import { formatInTimeZone } from 'date-fns-tz'
import { useState } from 'react'
import { daysSinceSync, MIN_MEASURED_DAYS, type HealthStats, type SyncState } from '../../lib/domain/health'
import { TIME_ZONE } from '../../lib/domain/week'
import type { WeekStats } from '../../lib/domain/weeklyReview'
import { formatCount, formatHours, formatNumber, formatShortDay, formatSigned } from '../../lib/format'
import { ChatPanel } from '../chat/ChatPanel'
import { ProposalCard } from './ProposalCard'
import type { ReviewProposal } from './reviewApi'
import { proposalTitle, signalText, workoutLabel } from './reviewText'
import { useWeeklyReview } from './useWeeklyReview'

type Props = { date: Date }

export function WeeklyReviewPage({ date }: Props) {
  const review = useWeeklyReview(date)
  const [discussed, setDiscussed] = useState<ReviewProposal | null>(null)

  if (review.loading) return <main className="page" aria-busy="true" />

  if (review.error) {
    return (
      <main className="page">
        <h1>Bilan</h1>
        <p role="alert" className="notice notice--error">
          Chargement impossible. Vérifiez le réseau, puis réessayez.
        </p>
        <button type="button" className="button" onClick={review.reload}>
          Réessayer
        </button>
      </main>
    )
  }

  if (review.empty || !review.stats) {
    return (
      <main className="page">
        <h1>Bilan</h1>
        <p className="muted">
          {review.firstReviewOn
            ? `Le premier bilan arrivera le ${formatShortDay(review.firstReviewOn)}, après une semaine de données.`
            : 'Le premier bilan arrivera après votre première semaine : enregistrez vos séances, vos protéines et une pesée.'}
        </p>
      </main>
    )
  }

  const title = (proposal: ReviewProposal) => proposalTitle(proposal, review.names)

  return (
    <main className="page">
      <h1>Bilan</h1>

      <WeekFigures stats={review.stats} sync={review.sync} date={date} />

      {(review.commentary.length > 0 || review.established) && (
        <section className="stack">
          <h2>Lecture de la semaine</h2>
          {review.commentary.length > 0 ? (
            review.commentary.map((sentence, index) => <p key={index}>{sentence}</p>)
          ) : (
            <p className="muted">Lecture indisponible cette semaine.</p>
          )}
        </section>
      )}

      {review.signals.length > 0 && (
        <section className="stack">
          <h2>Points d’attention</h2>
          <ul className="list">
            {review.signals.map((signal, index) => (
              <li key={`${signal.kind}-${index}`} className="card">
                {signalText(signal)}
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="stack">
        <h2>Propositions</h2>
        {review.waitingForSync && (
          <>
            <p className="muted" role="status">
              En attente de la synchronisation de la montre…
            </p>
            <button type="button" className="button" onClick={review.establishNow}>
              Établir le bilan sans attendre
            </button>
          </>
        )}
        {review.generating && (
          <p className="muted" role="status">
            Analyse de la semaine en cours…
          </p>
        )}
        {review.generationError && (
          <>
            <p role="alert" className="notice notice--warn">
              {review.generationError}
            </p>
            <button type="button" className="button" onClick={review.retryGeneration}>
              Relancer l’analyse
            </button>
          </>
        )}
        {!review.generating &&
          !review.waitingForSync &&
          !review.generationError &&
          review.proposals.length === 0 && (
          <p className="muted">Aucun ajustement proposé cette semaine.</p>
        )}
        {review.proposals.map((proposal) => (
          <ProposalCard
            key={proposal.id}
            proposal={proposal}
            title={title(proposal)}
            onAccept={() => void review.accept(proposal.id)}
            onRefuse={() => void review.refuse(proposal.id)}
            onDiscuss={() => setDiscussed(proposal)}
          />
        ))}
      </section>

      {discussed && (
        <ChatPanel
          key={discussed.id}
          context={{
            kind: 'proposal',
            proposalId: discussed.id,
            proposalKind: discussed.kind,
            title: title(discussed),
            rationale: discussed.rationale,
          }}
          title="En discuter"
          onClose={() => setDiscussed(null)}
        />
      )}
    </main>
  )
}

function WeekFigures({ stats, sync, date }: { stats: WeekStats; sync: SyncState; date: Date }) {
  const { sessions, protein, weight, waist, health } = stats

  return (
    <section className="card stack" aria-label="Chiffres de la semaine">
      <p className="muted">
        Du {formatShortDay(stats.from)} au {formatShortDay(stats.to)}
      </p>
      <p>
        Séances réalisées : {sessions.done} sur {sessions.planned}
      </p>
      <p>
        Cible protéines atteinte : {protein.daysMet} jours sur {protein.daysLogged} saisis
      </p>
      <p>
        Poids moyen : {weight.averageKg === null ? 'pas de pesée' : `${formatNumber(weight.averageKg, 1)} kg`}
        {weight.trendKgPerWeek !== null && ` · tendance ${formatSigned(weight.trendKgPerWeek)} kg / semaine`}
      </p>
      <p>
        Tour de taille : {waist.lastCm === null ? 'non mesuré' : `${formatNumber(waist.lastCm, 1)} cm`}
        {waist.deltaCm4Weeks !== null && ` (${formatSigned(waist.deltaCm4Weeks, 1)} cm en 4 semaines)`}
      </p>
      {health && <WatchFigures health={health} sync={sync} date={date} />}
    </section>
  )
}

/** Mesure à moyenne : sous le minimum de jours mesurés, on ne donne pas de chiffre. */
function incomplete(label: string, measured: number, unit: 'jour' | 'nuit'): string | null {
  if (measured === 0 || measured >= MIN_MEASURED_DAYS) return null
  const plural = measured > 1 ? 's' : ''
  const adjective = unit === 'nuit' ? `mesurée${plural}` : `mesuré${plural}`
  return `${label} : données incomplètes (${measured} ${unit}${plural} ${adjective})`
}

function watchLines(health: HealthStats): string[] {
  const { steps, sleep, restingHr, hrv, vo2max, workouts } = health
  const lines: (string | null)[] = []

  lines.push(
    incomplete('Pas', steps.daysMeasured, 'jour') ??
      (steps.averagePerDay === null
        ? null
        : `Pas : ${formatCount(steps.averagePerDay)} par jour (objectif ${formatCount(steps.target)}) · ${steps.daysAtTarget} jours sur ${steps.daysMeasured} au-dessus`),
  )
  lines.push(
    incomplete('Sommeil', sleep.nightsMeasured, 'nuit') ??
      (sleep.averageHours === null
        ? null
        : `Sommeil : ${formatHours(sleep.averageHours)} par nuit${
            sleep.shortNights > 0
              ? ` · ${sleep.shortNights} ${sleep.shortNights > 1 ? 'nuits' : 'nuit'} sous 6 h`
              : ''
          }`),
  )
  lines.push(
    incomplete('Fréquence cardiaque au repos', restingHr.daysMeasured, 'jour') ??
      (restingHr.averageBpm === null
        ? null
        : `Fréquence cardiaque au repos : ${formatNumber(restingHr.averageBpm, 0)} bpm${
            restingHr.baselineBpm === null ? '' : ` (d’habitude ${formatNumber(restingHr.baselineBpm, 0)})`
          }`),
  )
  lines.push(
    incomplete('Variabilité cardiaque', hrv.daysMeasured, 'jour') ??
      (hrv.averageMs === null
        ? null
        : `Variabilité cardiaque : ${formatNumber(hrv.averageMs, 0)} ms${
            hrv.baselineMs === null ? '' : ` (d’habitude ${formatNumber(hrv.baselineMs, 0)})`
          }`),
  )
  if (vo2max.last !== null) {
    lines.push(
      `Forme cardio : ${formatNumber(vo2max.last, 1)}${
        vo2max.delta8Weeks === null ? '' : ` (${formatSigned(vo2max.delta8Weeks, 1)} en 8 semaines)`
      }`,
    )
  }
  if (workouts.length > 0) {
    // Plusieurs types de la montre peuvent porter le même nom en français : on les réunit.
    const byLabel = new Map<string, { count: number; minutes: number }>()
    for (const { kind, count, minutes } of workouts) {
      const label = workoutLabel(kind)
      const group = byLabel.get(label) ?? { count: 0, minutes: 0 }
      byLabel.set(label, { count: group.count + count, minutes: group.minutes + minutes })
    }
    const parts = [...byLabel].map(
      ([label, { count, minutes }]) => `${label} × ${count} (${formatHours(minutes / 60)})`,
    )
    lines.push(`Activités de la montre : ${parts.join(' · ')}`)
  }
  return lines.filter((line) => line !== null)
}

/** Les chiffres de la montre, et l’état de sa synchronisation. */
function WatchFigures({ health, sync, date }: { health: HealthStats; sync: SyncState; date: Date }) {
  const { lastSyncAt } = health
  if (lastSyncAt === null) return null

  // Une montre muette depuis longtemps : ses chiffres ne disent plus rien de la semaine.
  if (sync === 'stopped') {
    return (
      <p className="muted">Montre : aucun envoi depuis le {formatInTimeZone(lastSyncAt, TIME_ZONE, 'dd/MM')}.</p>
    )
  }

  return (
    <>
      {watchLines(health).map((line) => (
        <p key={line}>{line}</p>
      ))}
      {sync === 'stale' && (
        <p role="alert" className="notice notice--warn">
          La montre n’a rien envoyé depuis {daysSinceSync(lastSyncAt, date)} jours.
        </p>
      )}
      <p className="muted">Montre synchronisée le {formatInTimeZone(lastSyncAt, TIME_ZONE, "dd/MM 'à' HH:mm")}</p>
    </>
  )
}
