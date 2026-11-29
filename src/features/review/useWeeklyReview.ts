import { useCallback, useEffect, useState } from 'react'
import { proposalKey, silencedKeys, type ProposalRecord } from '../../lib/domain/proposals'
import { detectSignals, type Signal } from '../../lib/domain/signals'
import { parisDay } from '../../lib/domain/week'
import { reviewPeriod, weekStats, type WeekStats } from '../../lib/domain/weeklyReview'
import * as api from './reviewApi'
import type { ReviewProposal } from './reviewApi'

export type ReviewState = {
  loading: boolean
  /** Vrai si la lecture a échoué : à distinguer d'un historique vide. */
  error: boolean
  reload(): void
  /** Aucune donnée encore : le bilan affiche un état initial, sans rien demander au modèle. */
  empty: boolean
  stats: WeekStats | null
  signals: Signal[]
  /** Nom des exercices par identifiant, pour lire les propositions. */
  names: Record<string, string>
  proposals: ReviewProposal[]
  /** Vrai pendant que le serveur établit le bilan de la semaine. */
  generating: boolean
  generationError: string | null
  accept(id: string): Promise<void>
  refuse(id: string): Promise<void>
}

/** Spec §7.2 : une proposition refusée trois fois n'est plus jamais montrée. */
function visible(proposals: ReviewProposal[], history: ProposalRecord[]): ReviewProposal[] {
  const silenced = silencedKeys(history)
  return proposals.filter((proposal) => !silenced.has(proposalKey(proposal.kind, proposal.target)))
}

export function useWeeklyReview(date: Date): ReviewState {
  const today = parisDay(date)
  const { weekOf } = reviewPeriod(today)

  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const [empty, setEmpty] = useState(false)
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
      const nothingYet =
        data.sessions.length === 0 && data.nutrition.length === 0 && data.weighIns.length === 0

      setEmpty(nothingYet)
      setStats(figures)
      setSignals(detected)
      setNames(exerciseNames)
      setProposals(visible(pending, history))
      setError(false)
      setLoading(false)

      // Le modèle n'est sollicité qu'avec quelque chose à interpréter, et une fois par semaine.
      if (nothingYet || reviewed || detected.length === 0) return

      setGenerating(true)
      setGenerationError(null)
      try {
        const { proposals: fresh } = await api.requestReview({ signals: detected, summary: figures })
        if (!active) return
        setProposals((current) => [
          ...current,
          ...visible(fresh, history).filter((proposal) => !current.some((known) => known.id === proposal.id)),
        ])
      } catch {
        if (active) setGenerationError('L’analyse de la semaine n’a pas abouti. Réessayez plus tard.')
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
    stats,
    signals,
    names,
    proposals,
    generating,
    generationError,
    accept,
    refuse,
  }
}
