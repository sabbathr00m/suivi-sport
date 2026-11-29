import { useCallback, useEffect, useState } from 'react'
import { isExpired, proposalKey, silencedKeys, type ProposalRecord } from '../../lib/domain/proposals'
import { detectSignals, type Signal } from '../../lib/domain/signals'
import { parisDay } from '../../lib/domain/week'
import { firstReviewDay, reviewPeriod, weekStats, type WeekStats } from '../../lib/domain/weeklyReview'
import * as api from './reviewApi'
import type { ReviewProposal } from './reviewApi'

export type ReviewState = {
  loading: boolean
  /** Vrai si la lecture a échoué : à distinguer d'un historique vide. */
  error: boolean
  reload(): void
  /**
   * Moins d'une semaine de données (ou aucune) : le bilan affiche un état initial, sans
   * rien demander au modèle.
   */
  empty: boolean
  /** Jour du premier bilan possible, pendant la première semaine ; `null` sinon. */
  firstReviewOn: string | null
  stats: WeekStats | null
  signals: Signal[]
  /** Nom des exercices par identifiant, pour lire les propositions. */
  names: Record<string, string>
  proposals: ReviewProposal[]
  /** Vrai pendant que le serveur établit le bilan de la semaine. */
  generating: boolean
  generationError: string | null
  /** Relance l'analyse après un échec, sans masquer les chiffres déjà affichés. */
  retryGeneration(): void
  accept(id: string): Promise<void>
  refuse(id: string): Promise<void>
}

/**
 * Propositions à montrer : ni réduites au silence par trois refus (spec §7.2), ni expirées
 * (au-delà d'une semaine, leurs chiffres sont périmés).
 */
function visible(proposals: ReviewProposal[], history: ProposalRecord[], today: string): ReviewProposal[] {
  const silenced = silencedKeys(history)
  return proposals.filter(
    (proposal) =>
      !silenced.has(proposalKey(proposal.kind, proposal.target)) &&
      !(proposal.status === 'pending' && isExpired(proposal.proposedOn, today)),
  )
}

export function useWeeklyReview(date: Date): ReviewState {
  const today = parisDay(date)
  const { weekOf } = reviewPeriod(today)

  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const [empty, setEmpty] = useState(false)
  const [firstReviewOn, setFirstReviewOn] = useState<string | null>(null)
  const [stats, setStats] = useState<WeekStats | null>(null)
  const [signals, setSignals] = useState<Signal[]>([])
  const [names, setNames] = useState<Record<string, string>>({})
  const [proposals, setProposals] = useState<ReviewProposal[]>([])
  const [generating, setGenerating] = useState(false)
  const [generationError, setGenerationError] = useState<string | null>(null)

  useEffect(() => {
    let active = true

    async function load() {
      const [{ data, names: exerciseNames }, { pending, history }, reviewed] = await Promise.all([
        api.fetchReviewData(today),
        api.fetchProposals(),
        api.hasReview(weekOf),
      ])
      if (!active) return

      const detected = detectSignals(data)
      const figures = weekStats(data)
      // Première semaine (ou aucune donnée) : état initial, aucun bilan demandé.
      const firstDay = firstReviewDay(data)
      const nothingYet = firstDay === null || today < firstDay

      setEmpty(nothingYet)
      setFirstReviewOn(nothingYet ? firstDay : null)
      setStats(figures)
      setSignals(detected)
      setNames(exerciseNames)
      setProposals(visible(pending, history, today))
      setError(false)
      setLoading(false)

      // Le modèle n'est sollicité qu'avec quelque chose à interpréter, et une fois par semaine.
      if (nothingYet || reviewed || detected.length === 0) {
        // Une analyse lancée par un chargement précédent ne concerne plus celui-ci.
        setGenerating(false)
        return
      }

      setGenerating(true)
      setGenerationError(null)
      try {
        const { proposals: fresh } = await api.requestReview({ signals: detected, summary: figures })
        if (!active) return
        setProposals((current) => [
          ...current,
          ...visible(fresh, history, today).filter((proposal) => !current.some((known) => known.id === proposal.id)),
        ])
      } catch {
        if (active) setGenerationError('L’analyse de la semaine n’a pas abouti.')
      } finally {
        if (active) setGenerating(false)
      }
    }

    load().catch(() => {
      if (!active) return
      setError(true)
      setLoading(false)
    })
    return () => {
      active = false
    }
  }, [today, weekOf, attempt])

  const reload = useCallback(() => {
    setLoading(true)
    setAttempt((count) => count + 1)
  }, [])

  // Les données sont relues sans masquer la page : seule l'attente de l'analyse s'affiche.
  const retryGeneration = useCallback(() => {
    setGenerationError(null)
    setGenerating(true)
    setAttempt((count) => count + 1)
  }, [])

  const patch = useCallback(
    (id: string, change: Partial<ReviewProposal>) =>
      setProposals((current) =>
        current.map((proposal) => (proposal.id === id ? ({ ...proposal, ...change } as ReviewProposal) : proposal)),
      ),
    [],
  )

  const decide = useCallback(
    async (id: string, decision: (id: string) => Promise<void>, status: ReviewProposal['status']) => {
      patch(id, { saving: true, error: null })
      try {
        await decision(id)
        patch(id, { saving: false, status })
      } catch (failure) {
        patch(id, {
          saving: false,
          error: failure instanceof Error ? failure.message : 'La décision n’a pas été enregistrée.',
        })
      }
    },
    [patch],
  )

  const accept = useCallback((id: string) => decide(id, api.acceptProposal, 'accepted'), [decide])
  const refuse = useCallback((id: string) => decide(id, api.refuseProposal, 'rejected'), [decide])

  return {
    loading,
    error,
    reload,
    empty,
    firstReviewOn,
    stats,
    signals,
    names,
    proposals,
    generating,
    generationError,
    retryGeneration,
    accept,
    refuse,
  }
}
