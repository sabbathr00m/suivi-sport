import { useId } from 'react'
import { changesProgram } from '../../lib/domain/proposals'
import { LinkButton, PrimaryButton, SecondaryButton } from '../../ui/Button'
import { IconBadge } from '../../ui/IconBadge'
import type { ReviewProposal } from './reviewApi'

type Props = {
  proposal: ReviewProposal
  /** Sur quoi porte la proposition : l'exercice, ou la cible de protéines. */
  category: { label: string; tone: 'seance' | 'proteines' }
  /** Le changement, en gros : « Passer à 36 kg ». */
  headline: string
  onAccept(): void
  onRefuse(): void
  onDiscuss(): void
}

/**
 * Une proposition (conception, §8.5 ; maquette 10:355) : sa catégorie, le changement en gros, le
 * raisonnement, et les trois actions de la spec. Décidée, elle garde son état.
 */
export function ProposalCard({ proposal, category, headline, onAccept, onRefuse, onDiscuss }: Props) {
  const categoryId = useId()
  const headlineId = useId()

  return (
    <section className="carte proposition" aria-labelledby={`${categoryId} ${headlineId}`}>
      <p className="proposition__categorie">
        <IconBadge icon={category.tone} tone={category.tone} size={26} />
        <span id={categoryId}>{category.label}</span>
      </p>
      <h3 id={headlineId} className="proposition__titre">
        {headline}
      </h3>
      <p className="carte__phrase">{proposal.rationale}</p>

      {proposal.error && (
        <p role="alert" className="message-erreur">
          {proposal.error}
        </p>
      )}

      {proposal.status === 'pending' ? (
        <div className="proposition__actions">
          <PrimaryButton disabled={proposal.saving} onClick={onAccept}>
            Accepter
          </PrimaryButton>
          <SecondaryButton disabled={proposal.saving} onClick={onRefuse}>
            Refuser
          </SecondaryButton>
          <LinkButton onClick={onDiscuss}>En discuter</LinkButton>
        </div>
      ) : (
        <p className={`proposition__decision proposition__decision--${proposal.status}`}>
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
