import { useCallback, useEffect, useRef, useState } from 'react'
import { syncState, waitsForWatch, type SyncState } from '../../lib/domain/health'
import { isExpired, proposalKey, silencedKeys, type ProposalRecord } from '../../lib/domain/proposals'
import { detectSignals, type Signal } from '../../lib/domain/signals'
import { parisDay } from '../../lib/domain/week'
import { firstReviewDay, hasData, reviewPeriod, weekStats, type WeekStats } from '../../lib/domain/weeklyReview'
import { latestPerDay } from '../../lib/domain/weight'
import * as api from './reviewApi'
import type { DecidedStatus, DecisionFailure, ReviewFailure, ReviewProposal } from './reviewApi'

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
  /**
   * Dernière pesée du matin de la période (conception, §8.5 : une pesée, pas un poids moyen ;
   * 11/12/2026).
   */
  weekWeighIn: number | null
  signals: Signal[]
  /** Nom des exercices par identifiant, pour lire les propositions. */
  names: Record<string, string>
  /** Écart de la fourchette de répétitions par exercice du programme, pour lire une proposition de volume. */
  repSpans: Record<string, number>
  proposals: ReviewProposal[]
  /** Vrai pendant que le serveur établit le bilan de la semaine. */
  generating: boolean
  generationError: string | null
  /**
   * Vrai quand minuit dimanche est passé sur l'écran de la semaine : le serveur n'analyse plus sa
   * période, `generationError` dit de revenir dans l'app au lieu d'offrir une relance vaine.
   */
  weekPassed: boolean
  /** Relance l'analyse après un échec, sans masquer les chiffres déjà affichés. */
  retryGeneration(): void
  /** La lecture de la semaine, une phrase par entrée ; vide tant que le bilan n'est pas établi. */
  commentary: string[]
  /** Vrai quand le bilan de la semaine est établi, avec ou sans commentaire. */
  established: boolean
  /** État de la synchronisation de la montre à l'ouverture de l'écran. */
  sync: SyncState
  /** Vrai quand le bilan attend la synchronisation du jour. */
  waitingForSync: boolean
  /** Établit le bilan sans attendre la montre. */
  establishNow(): void
  accept(id: string): Promise<void>
  refuse(id: string): Promise<void>
}

/** La base tenait déjà l'autre décision. */
const ALREADY_DECIDED: Record<DecidedStatus, string> = {
  accepted: 'Cette proposition avait déjà été acceptée.',
  rejected: 'Cette proposition avait déjà été refusée.',
}

/** La coquille ne passe à la nouvelle date qu'au retour dans l'app (App.tsx). */
const WEEK_PASSED =
  'Le bilan de cette semaine ne peut plus être établi. Quittez l’app, puis revenez-y pour voir celui de la semaine suivante.'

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

/**
 * Le bilan de la semaine. Avec `enabled` faux (onglet Bilan caché), les données se lisent mais
 * l'analyse ne part jamais ; elle part quand `enabled` devient vrai, avec les mêmes règles
 * (une fois par semaine, attente de la synchronisation) — conception, §8.5.
 */
export function useWeeklyReview(date: Date, enabled = true): ReviewState {
  const today = parisDay(date)
  const { weekOf } = reviewPeriod(today)
  const enabledNow = useRef(enabled)
  useEffect(() => {
    enabledNow.current = enabled
  })
  // Une analyse est due, mais l'onglet était caché : elle attend son affichage.
  const [deferred, setDeferred] = useState(false)

  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const [empty, setEmpty] = useState(false)
  const [firstReviewOn, setFirstReviewOn] = useState<string | null>(null)
  const [stats, setStats] = useState<WeekStats | null>(null)
  const [weekWeighIn, setWeekWeighIn] = useState<number | null>(null)
  const [signals, setSignals] = useState<Signal[]>([])
  const [names, setNames] = useState<Record<string, string>>({})
  const [repSpans, setRepSpans] = useState<Record<string, number>>({})
  const [proposals, setProposals] = useState<ReviewProposal[]>([])
  const [generating, setGenerating] = useState(false)
  const [generationError, setGenerationError] = useState<string | null>(null)
  const [commentary, setCommentary] = useState<string[]>([])
  const [established, setEstablished] = useState(false)
  const [sync, setSync] = useState<SyncState>('never')
  const [waitingForSync, setWaitingForSync] = useState(false)
  // Levée de l'attente : une fois demandée, elle vaut pour la semaine en cours.
  const skipWait = useRef(false)
  // Semaine à laquelle appartient la lecture affichée.
  const shownWeek = useRef(weekOf)

  useEffect(() => {
    let active = true

    // Nouvelle semaine sans rechargement : ni la lecture de la précédente ni l'échec de son
    // analyse ne restent affichés sous la nouvelle période, et l'attente de la montre se
    // demande de nouveau.
    if (shownWeek.current !== weekOf) {
      shownWeek.current = weekOf
      skipWait.current = false
      setCommentary([])
      setEstablished(false)
      setGenerationError(null)
    }

    async function load() {
      const [{ data, names: exerciseNames, repSpans: spans = {} }, { pending, history }, reviewed] = await Promise.all([
        api.fetchReviewData(today),
        api.fetchProposals(),
        api.fetchReview(weekOf),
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
      // La moyenne des matins reste dans le résumé envoyé à l'analyse ; l'écran montre le dernier.
      const periodWeighIns = latestPerDay(data.weighIns.filter((point) => point.day >= figures.from && point.day <= figures.to))
      setWeekWeighIn(periodWeighIns.at(-1)?.value ?? null)
      setSignals(detected)
      setNames(exerciseNames)
      setRepSpans(spans)
      // Une décision confirmée par la base ne redevient jamais « en attente » : la liste, lue avant elle
      // (retour sur l'onglet, puis « Accepter » aussitôt), ne remet pas la carte à décider. Une carte
      // dont la décision est en route garde son attente : sa réponse la complétera.
      setProposals((current) =>
        visible(pending, history, today).map((proposal) => {
          const shown = current.find((known) => known.id === proposal.id)
          return shown && (shown.saving || shown.status !== 'pending') ? shown : proposal
        }),
      )
      // L'âge du dernier envoi se mesure à l'heure qu'il est : `date` ne change qu'avec le jour
      // (la coquille la garde toute la journée), la limite des 48 h passerait sinon inaperçue.
      const now = new Date()
      const synced = syncState(data.health?.lastSyncAt ?? null, now)
      const waitForWatch = waitsForWatch(data.health, now)
      setSync(synced)
      if (reviewed) setCommentary(reviewed.commentary)
      setEstablished(Boolean(reviewed))
      // L'échec d'une analyse précédente ne reste pas affiché à côté du bilan trouvé, de l'attente
      // de la montre ou d'une analyse remise à plus tard ; une nouvelle demande dira le sien.
      setGenerationError(null)
      setError(false)
      setLoading(false)

      // Le modèle n'est sollicité qu'avec quelque chose à lire, et une fois par semaine.
      if (nothingYet || reviewed || !hasData(figures)) {
        // Une analyse lancée par un chargement précédent ne concerne plus celui-ci.
        setGenerating(false)
        setWaitingForSync(false)
        setDeferred(false)
        return
      }

      // Onglet caché : rien n'est demandé au modèle tant qu'il ne s'affiche pas.
      if (!enabledNow.current) {
        setGenerating(false)
        setWaitingForSync(false)
        setDeferred(true)
        return
      }
      setDeferred(false)

      // Rien reçu depuis minuit, ou pas les nuits : la veille n'est pas complète en base (voir
      // waitsForWatch). On laisse sa chance à la montre, sauf si la personne préfère ne pas attendre.
      if (!skipWait.current && waitForWatch) {
        setGenerating(false)
        setWaitingForSync(true)
        return
      }

      setWaitingForSync(false)
      setGenerating(true)
      try {
        const { proposals: fresh, commentary: lines, from } = await api.requestReview({
          signals: detected,
          summary: figures,
        })
        // L'analyse d'une autre période, attendue avant celle-ci (au changement de semaine), a pu
        // enregistrer ses propositions après la lecture du début ; la réponse de celle-ci ne les
        // redonne pas, le serveur les ayant trouvées déjà en attente.
        const latest = await api.fetchProposals().catch(() => null)
        // La réponse d'une autre période (l'analyse de la semaine d'avant encore en route au
        // changement de semaine) n'est pas la lecture de celle-ci.
        if (!active || from !== figures.from) return
        setCommentary(lines)
        setEstablished(true)
        const incoming = [...fresh, ...(latest?.pending ?? []).filter((proposal) => !fresh.some((known) => known.id === proposal.id))]
        setProposals((current) => [
          ...current,
          ...visible(incoming, latest?.history ?? history, today).filter(
            (proposal) => !current.some((known) => known.id === proposal.id),
          ),
        ])
      } catch (failure) {
        if (!active) return
        // Minuit dimanche passé : la période affichée ne s'analyse plus, une relance d'ici serait refusée.
        const passed = (failure as ReviewFailure | undefined)?.weekPassed
        setGenerationError(passed ? WEEK_PASSED : 'L’analyse de la semaine n’a pas abouti.')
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

  // L'onglet s'affiche et une analyse attendait : on relit puis on la lance.
  useEffect(() => {
    if (enabled && deferred) {
      setDeferred(false)
      setAttempt((count) => count + 1)
    }
  }, [enabled, deferred])

  // Rien reçu depuis minuit : de retour dans l'app, on regarde si un envoi est arrivé (« Mesures du
  // jour » passe au mieux toutes les heures, depuis le 11/12/2026).
  // Onglet caché, rien n'est relu à chaque retour : son affichage relit déjà le bilan (ReviewPage).
  useEffect(() => {
    if (!waitingForSync || !enabled) return
    const onVisible = () => {
      if (document.visibilityState === 'visible') setAttempt((count) => count + 1)
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [waitingForSync, enabled])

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

  const establishNow = useCallback(() => {
    skipWait.current = true
    setWaitingForSync(false)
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

  // Dernier geste fait sur chaque carte : la relecture d'un geste plus ancien ne le remplace pas.
  const lastGesture = useRef(new Map<string, number>())

  const decide = useCallback(
    async (id: string, decision: (id: string) => Promise<DecidedStatus>, status: DecidedStatus) => {
      const gesture = (lastGesture.current.get(id) ?? 0) + 1
      lastGesture.current.set(id, gesture)
      patch(id, { saving: true, error: null })
      try {
        // La base peut tenir l'autre décision : celle d'un geste précédent, dont la réponse s'était
        // perdue. La carte montre la sienne, et le dit.
        const reached = await decision(id)
        patch(id, { saving: false, status: reached, error: reached === status ? null : ALREADY_DECIDED[reached] })
      } catch (failure) {
        patch(id, {
          saving: false,
          error: failure instanceof Error ? failure.message : 'La décision n’a pas été enregistrée.',
        })
        // Issue inconnue (réseau coupé) : dès que la base répond, la carte montre la décision qu'elle a
        // gardée, sauf si un autre geste a été fait sur la carte entre-temps.
        void (failure as DecisionFailure | undefined)?.settled?.then((kept) => {
          if (lastGesture.current.get(id) !== gesture || (kept !== 'accepted' && kept !== 'rejected')) return
          patch(id, { status: kept, error: kept === status ? null : ALREADY_DECIDED[kept] })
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
    weekWeighIn,
    signals,
    names,
    repSpans,
    proposals,
    generating,
    generationError,
    weekPassed: generationError === WEEK_PASSED,
    retryGeneration,
    commentary,
    established,
    sync,
    waitingForSync,
    establishNow,
    accept,
    refuse,
  }
}
