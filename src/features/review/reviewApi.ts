import type { Json } from '../../lib/database.types'
import type { ProposalContent, ProposalRecord, ProposalStatus } from '../../lib/domain/proposals'
import type { Signal } from '../../lib/domain/signals'
import { isHourlyAutomation } from '../../lib/domain/health'
import { HEALTH_METRICS, type HealthMetric } from '../../lib/domain/healthMetrics'
import { addDays, parisDay, parisInstant } from '../../lib/domain/week'
import { reviewPeriod, type ReviewData, type WeekStats } from '../../lib/domain/weeklyReview'
import { SINGLE_DUMBBELL_EQUIPMENT } from '../../lib/domain/progression'
import { mergeByDay, morningWeighIns, weighInOf } from '../../lib/domain/weight'
import { supabase } from '../../lib/supabase'
import { summarizeHistory } from '../session/history'

export type ReviewProposal = ProposalContent & {
  id: string
  rationale: string
  status: ProposalStatus
  /** Jour (Paris) où la proposition a été faite : elle vaut une semaine. */
  proposedOn: string
  /** Échec de la dernière décision, à afficher sur la proposition. */
  error?: string | null
  saving?: boolean
}

/**
 * Données lues pour le bilan : six semaines suffisent aux signaux (stagnation sur les
 * dernières séances, tendance sur 3 semaines, tour de taille sur 4). Les séances sont lues
 * en entier : la montée en charge part de la toute première.
 */
const LOOKBACK_DAYS = 42

/**
 * Données de la montre lues : neuf semaines, pour la référence des 28 jours qui précèdent la
 * période et la forme cardio d'il y a 8 semaines (à une semaine près).
 */
export const HEALTH_LOOKBACK_DAYS = 63

/**
 * Envois relus pour trouver le dernier hors « Mesures du jour » : cent envois toutes les heures
 * couvrent plus de quatre jours, bien au-delà des 48 h d'attente du Bilan. Plus loin, les nuits ne
 * retiennent plus le Bilan.
 */
const SYNC_WINDOW = 100

/**
 * Séries lues au plus, par exercice, à la charge la plus lourde de l'haltère, les plus récentes
 * d'abord : autant que l'historique de l'écran de séance (RECENT_SETS de sessionApi), qui les
 * partage entre les exercices du jour. Le bilan voit donc au moins ce que voit l'écran.
 */
const AT_MAX_SETS = 500

/** Une lecture de plus après les autres : ses lignes, ou son erreur, comme les lectures groupées. */
async function readOrThrow<Row>(query: PromiseLike<{ data: Row[] | null; error: unknown }>): Promise<Row[]> {
  const { data, error } = await query
  if (error) throw error
  return data ?? []
}

const isHealthMetric = (metric: string): metric is HealthMetric =>
  (HEALTH_METRICS as readonly string[]).includes(metric)

export async function fetchReviewData(today: string): Promise<{
  data: ReviewData
  names: Record<string, string>
  /**
   * Écart entre le bas et le haut de la fourchette de répétitions, par exercice du programme actif :
   * une proposition de volume fixe le haut, le bas garde cet écart (accept_proposal).
   */
  repSpans?: Record<string, number>
}> {
  const since = addDays(today, -LOOKBACK_DAYS)
  const healthSince = addDays(today, -HEALTH_LOOKBACK_DAYS)
  // Lues en même temps que le reste ; un échec ici fait échouer le bilan, comme les autres lectures.
  const healthReads = Promise.all([
    supabase.from('health_daily').select('day, metric, value').gte('day', healthSince),
    supabase.from('health_sleep').select('night, asleep_h').gte('night', healthSince),
    supabase
      .from('health_workouts')
      .select('kind, started_at, duration_s')
      .gte('started_at', `${healthSince}T00:00:00Z`),
    // Une synchronisation vide (aucun jour reçu) ne prouve pas que la montre a parlé. Les derniers
    // envois : le plus récent dit la dernière synchronisation, le plus récent hors « Mesures du
    // jour » si les nuits sont à jour (attente du Bilan, voir waitsForWatch).
    supabase
      .from('health_syncs')
      .select('received_at, automation')
      .gt('days', 0)
      .order('received_at', { ascending: false })
      .limit(SYNC_WINDOW),
  ])
  const [profile, program, sessions, sets, nutrition, measurements, weighIns, tapes, catalogue] = await Promise.all([
    // Les charges de l'haltère : à la plus lourde, le signal « Haltère au maximum » (17/12/2026).
    supabase.from('profile').select('protein_target_g, dumbbell_loads').single(),
    supabase
      .from('program_days')
      .select(
        `weekday, program_versions!inner(is_active),
         program_exercises(target_sets, target_reps_min, target_reps_max, exercises(id, slug, name, tracks_load, equipment))`,
      )
      .eq('program_versions.is_active', true),
    supabase.from('sessions').select('session_date, program_day_id, status'),
    supabase
      .from('session_sets')
      .select('exercise_id, load_kg, reps, sessions!inner(session_date, program_day_id)')
      .gte('sessions.session_date', since)
      .lt('sessions.session_date', today)
      // PostgREST coupe à 1000 lignes : si la fenêtre en compte plus, ce sont les séries les
      // plus anciennes qui tombent, et les signaux ne lisent que les dernières séances.
      .order('performed_at', { ascending: false }),
    supabase
      .from('nutrition_days')
      .select('day, protein_g, target_met, deviation_declared')
      .gte('day', since),
    supabase.from('measurements').select('measured_on, weight_kg, waist_cm').gte('measured_on', since),
    // Pesées horodatées et tours de taille saisis sans poids (11/12/2026). Six semaines font moins
    // de 1 000 pesées ; au-delà, ce sont les plus anciennes qui tomberaient.
    supabase
      .from('weigh_ins')
      .select('measured_at, weight_kg, source')
      .gte('measured_at', parisInstant(since))
      .order('measured_at', { ascending: false }),
    supabase.from('tape_measurements').select('measured_on, waist_cm').gte('measured_on', since),
    supabase.from('exercises').select('slug, name'),
  ])
  if (profile.error) throw profile.error
  if (program.error) throw program.error
  if (sessions.error) throw sessions.error
  if (sets.error) throw sets.error
  if (nutrition.error) throw nutrition.error
  if (measurements.error) throw measurements.error
  if (weighIns.error) throw weighIns.error
  if (tapes.error) throw tapes.error
  if (catalogue.error) throw catalogue.error
  const [daily, sleep, workouts, syncs] = await healthReads
  if (daily.error) throw daily.error
  if (sleep.error) throw sleep.error
  if (workouts.error) throw workouts.error
  if (syncs.error) throw syncs.error
  const nightsSync = syncs.data.find((row) => !isHourlyAutomation(row.automation))

  const programExercises = program.data.flatMap((day) => day.program_exercises)
  // La charge la plus lourde de l'haltère unique, si l'on connaît ses charges possibles.
  // Comme les autres lectures (sessionApi, loads.ts) : un numeric peut arriver en texte.
  const possibleLoads = (profile.data.dumbbell_loads ?? []).map(Number).filter((load) => Number.isFinite(load) && load > 0)
  const maxDumbbellLoad = possibleLoads.length === 0 ? null : Math.max(...possibleLoads)
  const targets = Object.fromEntries(
    programExercises.map((row) => [
      row.exercises.id,
      { targetSets: row.target_sets, targetReps: row.target_reps_max },
    ]),
  )

  // Déjà validé au maximum de l'haltère ? L'écran de séance le juge sur ses 500 dernières séries
  // (une vingtaine de semaines) : le bilan lit aussi loin les séances à cette charge, au lieu de ses
  // six semaines, pour dire la même chose (relecture du 17/12/2026). Une lecture par exercice, pour
  // qu'un exercice n'en prive pas un autre, et seulement pour ceux faits à cette charge dans les six
  // semaines : les autres ne peuvent pas stagner au maximum.
  const atMaxCandidates =
    maxDumbbellLoad === null
      ? []
      : [
          ...new Set(
            programExercises
              .filter((row) => row.exercises.tracks_load && row.exercises.equipment === SINGLE_DUMBBELL_EQUIPMENT)
              .map((row) => row.exercises.id),
          ),
        ].filter((id) => sets.data.some((row) => row.exercise_id === id && Number(row.load_kg) >= maxDumbbellLoad))
  const atMaxSets =
    maxDumbbellLoad === null
      ? []
      : (
          await Promise.all(
            atMaxCandidates.map((id) =>
              readOrThrow(
                supabase
                  .from('session_sets')
                  .select('exercise_id, load_kg, reps, sessions!inner(session_date, program_day_id)')
                  .eq('exercise_id', id)
                  .gte('load_kg', maxDumbbellLoad)
                  .lt('sessions.session_date', today)
                  .order('performed_at', { ascending: false })
                  .limit(AT_MAX_SETS),
              ),
            ),
          )
        ).flat()

  // Chaque séance se juge aussi face à la cible de sa propre version : une hausse de volume ne
  // change pas après coup une séance validée en une séance manquée (relecture du 17/12/2026).
  const dayIds = [
    ...new Set(
      [...sets.data, ...atMaxSets].flatMap((row) => (row.sessions.program_day_id ? [row.sessions.program_day_id] : [])),
    ),
  ]
  const lines =
    dayIds.length === 0
      ? []
      : await readOrThrow(
          supabase
            .from('program_exercises')
            .select('program_day_id, exercise_id, target_sets, target_reps_max')
            .in('program_day_id', dayIds),
        )
  const sessionTargets = new Map(
    lines.map((line) => [
      `${line.program_day_id}|${line.exercise_id}`,
      { targetSets: line.target_sets, targetReps: line.target_reps_max },
    ]),
  )
  const pastSets = (rows: typeof sets.data) =>
    rows.map((row) => {
      const dayId = row.sessions.program_day_id
      const sessionTarget = dayId ? sessionTargets.get(`${dayId}|${row.exercise_id}`) : undefined
      return {
        exerciseId: row.exercise_id,
        sessionDate: row.sessions.session_date,
        loadKg: row.load_kg,
        reps: row.reps,
        ...(sessionTarget ? { sessionTarget } : {}),
      }
    })
  const history = summarizeHistory(pastSets(sets.data), targets)
  const atMaxHistory = summarizeHistory(pastSets(atMaxSets), targets)

  const data: ReviewData = {
    today,
    programWeekdays: [...new Set(program.data.map((day) => day.weekday))],
    proteinTargetG: profile.data.protein_target_g,
    sessions: sessions.data.map((row) => ({
      day: row.session_date,
      programDayId: row.program_day_id,
      status: row.status,
    })),
    // Un exercice par entrée, même s'il revient deux jours (le rowing du programme maison) : sinon
    // ses signaux sortiraient en double.
    exercises: [...new Map(programExercises.map((row) => [row.exercises.id, row.exercises])).values()]
      .filter((exercise) => exercise.tracks_load)
      .map((exercise) => ({
        slug: exercise.slug,
        name: exercise.name,
        entries: history[exercise.id] ?? [],
        ...(exercise.equipment === SINGLE_DUMBBELL_EQUIPMENT && maxDumbbellLoad !== null
          ? {
              maxLoadKg: maxDumbbellLoad,
              maxValidated: (atMaxHistory[exercise.id] ?? []).some(
                (entry) => entry.load >= maxDumbbellLoad && (entry.validatedThen ?? entry.allRepsCompleted),
              ),
            }
          : {}),
      })),
    nutrition: nutrition.data.map((row) => ({
      day: row.day,
      proteinG: row.protein_g,
      targetMet: row.target_met,
      deviationDeclared: row.deviation_declared,
    })),
    // Le poids du matin de chaque jour (11/12/2026) : la pesée qui fait foi avant midi, et les
    // anciennes pesées hebdomadaires ; une saisie de mensurations remplace le tour de taille du jour.
    weighIns: morningWeighIns(
      weighIns.data.map((row) => weighInOf({ at: row.measured_at, kg: row.weight_kg, source: row.source })),
      measurements.data.map((row) => ({ day: row.measured_on, value: row.weight_kg })),
    ),
    waists: mergeByDay(
      tapes.data.map((row) => ({ day: row.measured_on, value: row.waist_cm })),
      measurements.data.map((row) => ({ day: row.measured_on, value: row.waist_cm })),
    ),
    health: {
      daily: daily.data.flatMap((row) =>
        isHealthMetric(row.metric) ? [{ day: row.day, metric: row.metric, value: row.value }] : [],
      ),
      nights: sleep.data.map((row) => ({ night: row.night, asleepH: row.asleep_h })),
      workouts: workouts.data.map((row) => ({
        kind: row.kind,
        startedAt: row.started_at,
        durationS: row.duration_s,
      })),
      lastSyncAt: syncs.data[0] ? new Date(syncs.data[0].received_at).toISOString() : null,
      lastNightsSyncAt: nightsSync ? new Date(nightsSync.received_at).toISOString() : null,
    },
  }
  const names = Object.fromEntries(catalogue.data.map((row) => [row.slug, row.name]))
  const repSpans = Object.fromEntries(
    programExercises.map((row) => [row.exercises.slug, row.target_reps_max - row.target_reps_min]),
  )
  return { data, names, repSpans }
}

const isNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value)

/** Relit une proposition stockée ; une ligne de forme inattendue est ignorée. */
function toProposal(row: {
  id: string
  type: string
  content: Json
  reasoning: string
  status: ProposalStatus
  proposed_on: string
}): ReviewProposal | null {
  const content = row.content
  if (content === null || typeof content !== 'object' || Array.isArray(content)) return null
  const target = content.target
  const change = content.change
  if (typeof target !== 'string' || change === null || typeof change !== 'object' || Array.isArray(change)) {
    return null
  }
  const base = {
    id: row.id,
    target,
    rationale: row.reasoning,
    status: row.status,
    proposedOn: row.proposed_on,
  }
  switch (row.type) {
    case 'load':
      return isNumber(change.loadKg) ? { ...base, kind: 'load', change: { loadKg: change.loadKg } } : null
    case 'volume':
      return isNumber(change.sets) && isNumber(change.reps)
        ? { ...base, kind: 'volume', change: { sets: change.sets, reps: change.reps } }
        : null
    case 'protein_target':
      return isNumber(change.grams)
        ? { ...base, kind: 'protein_target', change: { grams: change.grams } }
        : null
    case 'exercise_swap':
      return typeof change.replacementSlug === 'string'
        ? { ...base, kind: 'exercise_swap', change: { replacementSlug: change.replacementSlug } }
        : null
    default:
      return null
  }
}

/** Propositions en attente, et l'historique complet pour compter les refus. */
export async function fetchProposals(): Promise<{
  pending: ReviewProposal[]
  history: ProposalRecord[]
}> {
  const { data, error } = await supabase
    .from('proposals')
    .select('id, type, content, reasoning, status, proposed_on')
    .order('created_at')
  if (error) throw error

  const proposals = data.flatMap((row) => toProposal(row) ?? [])
  return {
    pending: proposals.filter((proposal) => proposal.status === 'pending'),
    history: proposals.map(({ kind, target, status, proposedOn }) => ({ kind, target, status, proposedOn })),
  }
}

/** Le bilan de la semaine (clé : son lundi) s'il a déjà été établi, avec son commentaire. */
export async function fetchReview(weekOf: string): Promise<{ commentary: string[] } | null> {
  const { data, error } = await supabase
    .from('weekly_reviews')
    .select('commentary')
    .eq('week_of', weekOf)
    .maybeSingle()
  if (error) throw error
  if (data === null) return null
  const commentary = data.commentary
  return {
    commentary: Array.isArray(commentary) ? commentary.filter((line) => typeof line === 'string') : [],
  }
}

type ReviewReply = {
  proposals: ReviewProposal[]
  commentary: string[]
  /** Premier jour de la période lue : la réponse ne vaut que pour elle. */
  from: string
}

// Une seule demande à la fois par période : un écran remonté deux fois ne paie pas deux bilans,
// et la nouvelle semaine ne reprend pas l'analyse de la précédente encore en route.
const inFlight = new Map<string, Promise<ReviewReply>>()

/** Au-delà, la fonction du bilan ne tourne plus : Vercel l'arrête à 300 s (api/_lib/anthropic.ts). */
const SERVER_MAX_MS = 300_000

/**
 * Réponse perdue en route (iPhone verrouillé, réseau coupé) : la fonction du serveur va au bout et
 * paie son appel au modèle. Plutôt qu'en payer un second, on relit le bilan qu'elle enregistre tant
 * qu'elle peut encore tourner ; `null` si rien n'est venu.
 */
async function savedReview(weekOf: string, deadline: number): Promise<Omit<ReviewReply, 'from'> | null> {
  for (let wait = 1_000; ; wait = Math.min(wait * 2, 5_000)) {
    const review = await fetchReview(weekOf).catch(() => null)
    if (review) {
      // Sans les propositions, la relecture n'est pas finie : elle reprend au tour suivant, plutôt
      // que de montrer « aucun ajustement » à côté d'une proposition qui attend.
      const read = await fetchProposals().catch(() => null)
      if (read) return { commentary: review.commentary, proposals: read.pending }
    }
    if (Date.now() >= deadline) return null
    await new Promise((resolve) => setTimeout(resolve, wait))
  }
}

/**
 * Envois dont la fonction du serveur peut encore tourner, gardés sur l'appareil (période → heure
 * d'envoi) : relancée par iOS pendant l'analyse, l'app relit ce que le serveur enregistre au lieu
 * de payer un second appel au modèle.
 */
const SENT_KEY = 'suivi-sport:bilans-en-cours'

function readSent(): Record<string, number> {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(SENT_KEY) ?? '{}')
    if (typeof stored !== 'object' || stored === null) return {}
    const now = Date.now()
    // Une heure d'envoi à venir (horloge changée) ne vaut rien : elle ferait attendre sans fin.
    return Object.fromEntries(
      Object.entries(stored).filter(
        (entry): entry is [string, number] =>
          typeof entry[1] === 'number' && now - entry[1] >= 0 && now - entry[1] < SERVER_MAX_MS,
      ),
    )
  } catch {
    return {}
  }
}

function noteSent(from: string, at: number | null) {
  try {
    const sent = readSent()
    if (at === null) delete sent[from]
    else sent[from] = at
    localStorage.setItem(SENT_KEY, JSON.stringify(sent))
  } catch {
    // Stockage refusé : une relance de l'app renverrait la demande, comme avant.
  }
}

/** Minuit dimanche est passé depuis le calcul de l'écran : sa période n'est plus celle du bilan. */
const isPast = (from: string) => from < reviewPeriod(parisDay(new Date())).from

/** Échec d'une demande de bilan ; `weekPassed` : sa période est passée, la relancer ne servirait à rien. */
export type ReviewFailure = Error & { weekPassed?: boolean }

const weekPassed = (): ReviewFailure =>
  Object.assign(new Error('La semaine de ce bilan est passée.'), { weekPassed: true })

/** Demande le bilan de la semaine au serveur, qui interroge le modèle au plus une fois. */
export function requestReview(body: {
  signals: Signal[]
  summary: WeekStats
}): Promise<ReviewReply> {
  const { from } = body.summary
  const pending = inFlight.get(from)
  if (pending) return pending
  // L'analyse d'une autre période encore en route (celle de la semaine passée, au changement de
  // semaine) : celle-ci part après elle, pour que le serveur voie ses propositions et n'enregistre
  // pas deux fois la même. Son échec ne compte pas ici.
  const earlier = Promise.allSettled([...inFlight.values()])
  const currentAtCall = !isPast(from)
  const reply = (async () => {
    await earlier
    // Envois d'avant une relance de l'app : la fonction du serveur peut encore enregistrer leur
    // bilan. Celui de cette période est relu au lieu d'être redemandé ; celui d'une autre passe
    // d'abord, comme `earlier`.
    let waited = false
    for (const [sentFrom, at] of Object.entries(readSent())) {
      waited = true
      const saved = await savedReview(addDays(sentFrom, 7), at + SERVER_MAX_MS)
      noteSent(sentFrom, null)
      if (sentFrom === from && saved) return { from, ...saved }
    }
    // Attendue jusqu'après minuit dimanche, la demande d'une semaine passée ne part plus : le serveur,
    // qui range le bilan sous le lundi de sa propre date, l'enregistrerait comme celui de la nouvelle
    // semaine. L'écran de la nouvelle semaine fait sa propre demande.
    if (waited && isPast(from)) throw weekPassed()
    const { data } = await supabase.auth.getSession()
    const token = data.session?.access_token
    if (!token) throw new Error('Session expirée.')

    const sentAt = Date.now()
    // Partie après minuit dimanche, la période passée est refusée par le serveur : rien ne sera
    // enregistré pour elle. Ni notée sur l'appareil ni attendue après une réponse perdue, elle ne
    // retient pas la demande de la nouvelle semaine, pas même dans l'app relancée par iOS.
    const pastAtSend = isPast(from)
    if (!pastAtSend) noteSent(from, sentAt)
    let response: Response
    try {
      response = await fetch('/api/review', {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
        body: JSON.stringify(body),
      })
    } catch (lost) {
      if (pastAtSend) throw weekPassed()
      // La demande reste en cours pendant l'attente : ni un retour sur l'onglet, ni la semaine
      // suivante ne la relancent.
      const saved = await savedReview(addDays(from, 7), sentAt + SERVER_MAX_MS)
      if (!saved) throw lost
      return { from, ...saved }
    }
    if (!response.ok) {
      // 409 : la période n'est pas celle de la date du serveur, qui rend la sienne. S'il en est à une
      // semaine suivante, la relancer d'ici n'aboutira pas, même si l'horloge du téléphone retarde ;
      // s'il en est encore à la précédente (son horloge retarde), une relance passera.
      if (response.status === 409) {
        const refusal = (await response.json().catch(() => null)) as { from?: unknown } | null
        if (typeof refusal?.from === 'string' ? refusal.from > from : isPast(from)) throw weekPassed()
      }
      throw new Error(`Bilan indisponible (${response.status}).`)
    }
    const result = (await response.json()) as { proposals: ReviewProposal[]; commentary?: string[] }
    return {
      from,
      commentary: result.commentary ?? [],
      proposals: result.proposals.map(({ id, kind, target, change, rationale, status, proposedOn }) => ({
        id,
        kind,
        target,
        change,
        rationale,
        status,
        proposedOn,
      })) as ReviewProposal[],
    }
  })()
    // Minuit dimanche passé pendant la demande (modèle trop long, par exemple) : une relance d'ici
    // serait refusée.
    .catch((failure: unknown) => {
      throw currentAtCall && isPast(from) ? weekPassed() : failure
    })
    .finally(() => {
      inFlight.delete(from)
      noteSent(from, null)
    })
  inFlight.set(from, reply)
  return reply
}

/** Une proposition décidée : acceptée ou refusée. */
export type DecidedStatus = Exclude<ProposalStatus, 'pending'>

const NOT_SAVED = 'La décision n’a pas été enregistrée. Vérifiez le réseau, puis réessayez.'

/** Échec d'une décision ; `settled` : la base relue de nouveau, quand l'issue est restée inconnue. */
export type DecisionFailure = Error & { settled?: Promise<ProposalStatus | null> }

/**
 * Ce que la base tient pour une proposition ; `null` si elle ne répond pas. Sans `retry`, pas de
 * nouvelles tentatives : hors réseau, l'échec se dit aussitôt sur la carte.
 */
async function storedStatus(id: string, retry = false): Promise<ProposalStatus | null> {
  const { data, error } = await supabase.from('proposals').select('status').eq('id', id).maybeSingle().retry(retry)
  return error || !data ? null : data.status
}

/**
 * Ni la décision ni sa relecture n'ont eu de réponse (réseau coupé) : la base a peut-être gardé la
 * décision. L'échec se dit aussitôt, et la base est relue en arrière-plan avec les nouvelles
 * tentatives d'une lecture (1, 2 puis 4 s) : après une coupure brève, la carte montre ce qu'elle a gardé.
 */
function unconfirmed(id: string): DecisionFailure {
  return Object.assign(new Error(NOT_SAVED), { settled: storedStatus(id, true) })
}

/**
 * Accepte une proposition. Le versionnement se fait en base, d'un bloc : nouvelle version
 * du programme et ancienne version gardée intacte, ou rien du tout. Rend la décision que la base
 * tient : celle d'un geste précédent dont la réponse s'est perdue (iPhone verrouillé, réseau
 * coupé) reste la sienne.
 */
export async function acceptProposal(id: string): Promise<DecidedStatus> {
  const { error } = await supabase.rpc('accept_proposal', { p_proposal_id: id })
  if (!error) return 'accepted'
  // Réponse perdue, ou proposition déjà décidée : la base dit ce qui est passé.
  const status = await storedStatus(id)
  if (status === 'accepted' || status === 'rejected') return status
  // Les refus de la base (garde-fous) ont un message en français ; le reste est un incident.
  if (error.code === 'P0001') throw new Error(error.message)
  throw status === null ? unconfirmed(id) : new Error(NOT_SAVED)
}

/**
 * Refuse une proposition : le programme ne bouge pas, le refus est compté. Rend la décision que
 * la base tient, comme `acceptProposal`.
 */
export async function refuseProposal(id: string): Promise<DecidedStatus> {
  const { data, error } = await supabase
    .from('proposals')
    .update({ status: 'rejected', decided_at: new Date().toISOString() })
    .eq('id', id)
    .eq('status', 'pending')
    .select('id')
  if (!error && data.length > 0) return 'rejected'
  // Aucune ligne touchée, ou réponse perdue : une acceptation dont la réponse s'est perdue a pu
  // passer avant. « Refusée » ne s'affiche que si la base le dit.
  const status = await storedStatus(id)
  if (status === 'accepted' || status === 'rejected') return status
  throw status === null ? unconfirmed(id) : new Error(NOT_SAVED)
}
