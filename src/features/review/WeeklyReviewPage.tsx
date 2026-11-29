import { useState } from 'react'
import type { WeekStats } from '../../lib/domain/weeklyReview'
import { formatNumber, formatShortDay, formatSigned } from '../../lib/format'
import { ChatPanel } from '../chat/ChatPanel'
import { ProposalCard } from './ProposalCard'
import type { ReviewProposal } from './reviewApi'
import { proposalTitle, signalText } from './reviewText'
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

      <WeekFigures stats={review.stats} />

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
        {!review.generating && !review.generationError && review.proposals.length === 0 && (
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

function WeekFigures({ stats }: { stats: WeekStats }) {
  const { sessions, protein, weight, waist } = stats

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
    </section>
  )
}
