import { useId } from 'react'
import { changesProgram } from '../../lib/domain/proposals'
import type { ReviewProposal } from './reviewApi'

type Props = {
  proposal: ReviewProposal
  title: string
  onAccept(): void
  onRefuse(): void
  onDiscuss(): void
}

/** Une proposition, son raisonnement, et les trois actions de la spec : accepter, refuser, en discuter. */
export function ProposalCard({ proposal, title, onAccept, onRefuse, onDiscuss }: Props) {
  const titleId = useId()

  return (
    <section className="card stack" aria-labelledby={titleId}>
      <h3 id={titleId}>{title}</h3>
      <p>{proposal.rationale}</p>

      {proposal.error && (
        <p role="alert" className="notice notice--error">
          {proposal.error}
        </p>
      )}

      {proposal.status === 'pending' ? (
        <div className="row row--wrap">
          <button type="button" className="button" disabled={proposal.saving} onClick={onAccept}>
            Accepter
          </button>
          <button
            type="button"
            className="button button--ghost"
            disabled={proposal.saving}
            onClick={onRefuse}
          >
            Refuser
          </button>
          <button type="button" className="button button--ghost" onClick={onDiscuss}>
            En discuter
          </button>
        </div>
      ) : (
        <p className="tag">
          {proposal.status === 'rejected'
            ? 'Refusée'
            : changesProgram(proposal.kind)
              ? 'Acceptée : nouvelle version du programme'
              : 'Acceptée : cible mise à jour'}
        </p>
      )}
    </section>
  )
}
