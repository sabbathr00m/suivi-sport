import { useCallback, useEffect, useState } from 'react'
import { isExpired, proposalKey, silencedKeys } from '../../lib/domain/proposals'
import { parisDay } from '../../lib/domain/week'
import { reviewPeriod } from '../../lib/domain/weeklyReview'
import { fetchProposals, fetchReview } from './reviewApi'

export type ReviewStatus = {
  loading: boolean
  /** La lecture a échoué : Aujourd'hui n'annonce alors rien. */
  error: boolean
  /** Le bilan de la semaine est établi. */
  established: boolean
  /** Propositions qui attendent une décision, comptées comme le Bilan les montre. */
  pendingProposals: number
  reload(): void
}

/**
 * Où en est le bilan de la semaine, pour la carte d'Aujourd'hui. Lecture seule : le bilan ne
 * s'établit qu'à l'ouverture de l'onglet Bilan (spec principale, §12), jamais d'ici.
 */
export function useReviewStatus(date: Date): ReviewStatus {
  const today = parisDay(date)
  const { weekOf } = reviewPeriod(today)

  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(false)
  const [established, setEstablished] = useState(false)
  const [pendingProposals, setPendingProposals] = useState(0)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let active = true
    setLoading(true)
    Promise.all([fetchReview(weekOf), fetchProposals()]).then(
      ([review, { pending, history }]) => {
        if (!active) return
        // Mêmes règles que le Bilan : ni réduites au silence par trois refus, ni expirées.
        const silenced = silencedKeys(history)
        const visible = pending.filter(
          (proposal) =>
            !silenced.has(proposalKey(proposal.kind, proposal.target)) && !isExpired(proposal.proposedOn, today),
        )
        setEstablished(review !== null)
        setPendingProposals(visible.length)
        setError(false)
        setLoading(false)
      },
      () => {
        if (!active) return
        setEstablished(false)
        setPendingProposals(0)
        setError(true)
        setLoading(false)
      },
    )
    return () => {
      active = false
    }
  }, [today, weekOf, attempt])

  const reload = useCallback(() => setAttempt((count) => count + 1), [])

  return { loading, error, established, pendingProposals, reload }
}
