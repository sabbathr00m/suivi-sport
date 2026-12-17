import { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { suggestLoad } from '../../lib/domain/progression'
import { isoWeekday, parisDay } from '../../lib/domain/week'
import * as api from './sessionApi'
import { SessionLogContext } from './sessionLogContext'
import type { ProgramDay, SessionLog, SessionSet, SetInput, SyncState } from './types'

let nextKey = 0
const newKey = () => `set-${++nextKey}`

/** Série gardée sur l'appareil ; son jour de programme permet de l'envoyer un autre jour. */
type UnsyncedSet = Pick<SessionSet, 'exerciseId' | 'setNumber' | 'loadKg' | 'reps'> & { programDayId?: string }

/** La place d'une série : son exercice et son numéro, uniques dans une séance en base. */
type Slot = Pick<SessionSet, 'exerciseId' | 'setNumber'>

/**
 * Série annulée sans savoir si elle est en base : son écriture a échoué ou n'a pas répondu, mais
 * elle a pu y arriver, avec sa séance. Sa suppression attend sur l'appareil que le réseau
 * revienne, et son numéro reste pris d'ici là. `partial` : la séance était terminée et ne l'est plus
 * sans cette série ; une fois la suppression faite, elle repasse « partielle ».
 */
type PendingDeletion = Slot & { programDayId: string; partial?: boolean }

// Les séries pas encore écrites en base sont gardées sur l'appareil : elles survivent
// à un changement d'onglet ou à un rechargement, tant qu'elles ne sont pas synchronisées.
// Chaque changement ne touche que sa série : un autre écran, ou une réponse tardive, ne
// réécrit jamais la file entière (perte P1 du contrôle du 03/12).
const QUEUE_PREFIX = 'suivi-sport:series-non-synchronisees:'
const storageKey = (day: string) => `${QUEUE_PREFIX}${day}`
const DELETIONS_PREFIX = 'suivi-sport:suppressions-en-attente:'
const deletionsKey = (day: string) => `${DELETIONS_PREFIX}${day}`
// Une séance arrêtée avant la fin l'est pour la journée (conception, §8.3).
const endedKey = (day: string) => `suivi-sport:seance-arretee:${day}`

const DELETE_ERROR = 'La série n’a pas été supprimée. Vérifiez le réseau, puis réessayez.'

function readList<T>(key: string): T[] {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(key) ?? '[]')
    return Array.isArray(parsed) ? (parsed as T[]) : []
  } catch {
    return []
  }
}

function storeList(key: string, list: unknown[]) {
  try {
    if (list.length === 0) localStorage.removeItem(key)
    else localStorage.setItem(key, JSON.stringify(list))
  } catch {
    // Stockage indisponible (navigation privée, quota) : on garde au moins l'état en mémoire.
  }
}

const sameSlot = (a: Slot, b: Slot) => a.exerciseId === b.exerciseId && a.setNumber === b.setNumber

const sameValues = (a: UnsyncedSet, b: UnsyncedSet) => sameSlot(a, b) && a.loadKg === b.loadKg && a.reps === b.reps

const readUnsynced = (day: string) => readList<UnsyncedSet>(storageKey(day))

/** Garde une série sur l'appareil jusqu'à sa réponse : à la place de celle de même numéro, sinon à la suite. */
function keepQueued(day: string, set: UnsyncedSet) {
  const queued = readUnsynced(day)
  const index = queued.findIndex((item) => sameSlot(item, set))
  if (index >= 0) queued[index] = set
  else queued.push(set)
  storeList(storageKey(day), queued)
}

/** Retire de la file d'un jour une série désormais en base (une correction plus récente reste). */
function forgetQueued(day: string, set: UnsyncedSet) {
  storeList(
    storageKey(day),
    readUnsynced(day).filter((queued) => !sameValues(queued, set)),
  )
}

/** Retire de la file une série supprimée, quelles que soient ses valeurs. */
function dropQueued(day: string, slot: Slot) {
  storeList(
    storageKey(day),
    readUnsynced(day).filter((queued) => !sameSlot(queued, slot)),
  )
}

const readDeletions = (day: string) => readList<PendingDeletion>(deletionsKey(day))

function keepDeletion(day: string, deletion: PendingDeletion) {
  storeList(deletionsKey(day), [...readDeletions(day).filter((item) => !sameSlot(item, deletion)), deletion])
}

function forgetDeletion(day: string, slot: Slot) {
  storeList(
    deletionsKey(day),
    readDeletions(day).filter((item) => !sameSlot(item, slot)),
  )
}

/**
 * Plus grand numéro donné ou lu en base pendant cette ouverture de l'app, par jour et par exercice :
 * la prochaine série prend au-dessus, même si l'écran montre une liste périmée (J2). Seule une
 * suppression confirmée par la base le fait redescendre.
 */
type HighestNumbers = Map<string, number>
const highestKey = (day: string, exerciseId: string) => `${day}#${exerciseId}`

function noteNumber(highest: HighestNumbers, day: string, slot: Slot) {
  const key = highestKey(day, slot.exerciseId)
  highest.set(key, Math.max(highest.get(key) ?? 0, slot.setNumber))
}

/** La base a confirmé la suppression : si c'était le plus grand numéro, il redevient libre. */
function freeNumber(highest: HighestNumbers, day: string, slot: Slot) {
  const key = highestKey(day, slot.exerciseId)
  if (highest.get(key) === slot.setNumber) highest.set(key, slot.setNumber - 1)
}

const toQueued = (set: SessionSet, programDayId: string | undefined): UnsyncedSet => ({
  exerciseId: set.exerciseId,
  setNumber: set.setNumber,
  loadKg: set.loadKg,
  reps: set.reps,
  programDayId,
})

/** Supprime en base une série annulée hors réseau ; vrai si c'est fait, sinon elle reste notée. */
async function sendDeletion(day: string, deletion: PendingDeletion): Promise<boolean> {
  try {
    await api.deleteSet({
      day,
      programDayId: deletion.programDayId,
      exerciseId: deletion.exerciseId,
      setNumber: deletion.setNumber,
    })
    forgetDeletion(day, deletion)
    return true
  } catch {
    return false
  }
}

/**
 * Vrai si la séance de ce jour a en base toutes ses séries prévues : un jour que l'écran ne montre
 * plus (l'app reprise après minuit, ou relancée) se juge en base, pas sur la liste affichée. Les
 * séries prévues sont celles de son propre jour de programme, même remplacé depuis par une nouvelle
 * version (une proposition acceptée le jour de la séance) : le jour de même rang de la version
 * active a un autre identifiant, et peut-être d'autres séries prévues.
 */
async function completeInBase(day: string, programDayId: string): Promise<boolean> {
  const pendingBefore = readDeletions(day)
  const [programDay, stored] = await Promise.all([api.fetchProgramDayById(programDayId), api.fetchSetsOfDay(day)])
  if (!programDay) return false
  // Une série dont la suppression attend encore sur l'appareil ne compte pas : elle partira, et sa
  // suppression n'emporte pas toujours le changement de statut (elle n'en avait pas besoin à l'écran).
  // La file est relue après la lecture : une suppression notée entre-temps est écartée aussi.
  const pending = [...pendingBefore, ...readDeletions(day)]
  const kept = stored.filter((set) => !pending.some((deletion) => sameSlot(deletion, set)))
  return programDay.exercises.every(
    (exercise) => kept.filter((set) => set.exerciseId === exercise.exerciseId).length >= exercise.targetSets,
  )
}

/** Jours antérieurs à `today` dont l'appareil garde des séries ou des suppressions. */
function earlierQueuedDays(today: string): string[] {
  try {
    const days = new Set<string>()
    for (const key of Object.keys(localStorage)) {
      for (const prefix of [QUEUE_PREFIX, DELETIONS_PREFIX]) {
        if (key.startsWith(prefix)) days.add(key.slice(prefix.length))
      }
    }
    return [...days].filter((day) => day < today)
  } catch {
    return []
  }
}

// Un seul envoi des jours précédents à la fois, même si plusieurs écrans le demandent.
let flushing: Promise<{ changed: number; remaining: number }> | null = null

/**
 * Envoie les séries restées sur l'appareil des jours précédents (une séance finie hors réseau,
 * puis minuit), et leurs suppressions en attente ; rend combien de changements ont atteint la base
 * et combien de séries restent à envoyer. Une ancienne série sans jour de programme prend celui de
 * son jour de la semaine. `deletions` rend les suppressions du journal encore en route.
 */
function flushEarlierDays(
  today: string,
  deletions: () => Promise<unknown>[],
): Promise<{ changed: number; remaining: number }> {
  if (flushing) return flushing
  const run = (async () => {
    let changed = 0
    let remaining = 0
    for (const day of earlierQueuedDays(today)) {
      let fallbackId: string | null | undefined
      // Séances de ce jour qui ont reçu une série : complètes en base, elles passent « terminées ».
      const written = new Set<string>()
      for (const set of readUnsynced(day)) {
        if (!set.programDayId && fallbackId === undefined) {
          fallbackId = (await api.fetchProgramDay(isoWeekday(day)).catch(() => null))?.id ?? null
        }
        const programDayId = set.programDayId ?? fallbackId
        if (!programDayId) {
          remaining++
          continue
        }
        try {
          await api.saveSet({ day, programDayId, exerciseId: set.exerciseId, setNumber: set.setNumber, loadKg: set.loadKg, reps: set.reps })
          forgetQueued(day, set)
          written.add(programDayId)
          changed++
        } catch {
          remaining++
        }
      }
      // Une séance restée vide en base compterait comme faite, et déciderait de la suivante.
      for (const deletion of readDeletions(day)) {
        if (!(await sendDeletion(day, deletion))) continue
        changed++
        // Terminée, la séance de ce jour ne l'est plus sans cette série : elle repasse « partielle »,
        // sauf si elle est de nouveau complète en base (la série refaite avant minuit).
        if (deletion.partial && !(await completeInBase(day, deletion.programDayId).catch(() => false))) {
          await api.markSessionPartial({ day, programDayId: deletion.programDayId }).catch(() => {})
        }
      }
      for (const programDayId of written) await markDoneIfCompleteInBase(day, programDayId, deletions)
    }
    return { changed, remaining }
  })()
  flushing = run
  void run.finally(() => {
    if (flushing === run) flushing = null
  })
  return run
}

/**
 * Une série d'un jour que l'écran ne montre plus est arrivée en base (l'envoi des jours précédents,
 * ou une réponse après minuit) : la séance complète en base passe « terminée », comme à l'écran.
 * Une suppression en route, d'abord : la base, lue avant qu'elle n'aboutisse, compterait encore sa
 * série ; la relecture attend qu'elle finisse, et recommence si une autre part pendant ce temps.
 * Celles qui attendent sur l'appareil, completeInBase les écarte.
 */
async function markDoneIfCompleteInBase(day: string, programDayId: string, deletions: () => Promise<unknown>[]) {
  for (let pending = deletions(); pending.length > 0; pending = deletions()) await Promise.allSettled(pending)
  const complete = await completeInBase(day, programDayId).catch(() => false)
  if (deletions().length > 0) return markDoneIfCompleteInBase(day, programDayId, deletions)
  if (complete) await api.markSessionDone({ day, programDayId }).catch(() => {})
}

function readEnded(day: string): boolean {
  try {
    return localStorage.getItem(endedKey(day)) === '1'
  } catch {
    return false
  }
}

function writeEnded(day: string, ended: boolean) {
  try {
    if (ended) localStorage.setItem(endedKey(day), '1')
    else localStorage.removeItem(endedKey(day))
  } catch {
    // Sans stockage, l'arrêt vaut au moins jusqu'au prochain rechargement.
  }
}

const slotId = (slot: Slot) => `${slot.exerciseId}#${slot.setNumber}`

/** Chaque exercice du jour a au moins ses séries prévues, toutes écrites en base. */
const isComplete = (day: ProgramDay, sets: SessionSet[]) =>
  day.exercises.every(
    (exercise) =>
      sets.filter((set) => set.exerciseId === exercise.exerciseId && set.sync === 'synced').length >=
      exercise.targetSets,
  )

/** Comme isComplete, vu de la base : une série en base compte, même avec une correction en attente. */
const isCompleteInBase = (day: ProgramDay, sets: SessionSet[]) =>
  day.exercises.every(
    (exercise) =>
      sets.filter((set) => set.exerciseId === exercise.exerciseId && (set.sync === 'synced' || set.inDatabase === true))
        .length >= exercise.targetSets,
  )

function checkValues(loadKg: number | null, reps: number) {
  if (loadKg !== null && !(loadKg > 0)) throw new Error('La charge doit être supérieure à 0.')
  if (!(reps > 0)) throw new Error('Les répétitions doivent être supérieures à 0.')
}

/**
 * Le journal de séance du jour. Dans l'app, la coquille en tient une seule copie pour tous ses
 * écrans (`SessionLogContext`) : une seule file, un seul renvoi, et le mode séance retrouve sa
 * séance telle quelle en revenant. Sans elle, ou pour un autre jour, l'appel tient la sienne.
 */
export function useSessionLog(date: Date): SessionLog {
  const shared = useContext(SessionLogContext)
  const fromShell = shared !== null && shared.day === parisDay(date)
  const own = useDayLog(date, !fromShell)
  return fromShell ? shared.log : own
}

function useDayLog(date: Date, enabled: boolean): SessionLog {
  const day = parisDay(date)

  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const [programDay, setProgramDay] = useState<ProgramDay | null>(null)
  const [sets, setSets] = useState<SessionSet[]>([])
  const [ended, setEnded] = useState(() => readEnded(day))
  const [lastSetAt, setLastSetAt] = useState<string | null>(null)
  const [deleteError, setDeleteError] = useState<string | null>(null)
  const [queuedElsewhere, setQueuedElsewhere] = useState(0)
  const [earlierSent, setEarlierSent] = useState(0)
  // Chaque chargement qui trouve des séries en échec les renvoie, sans geste.
  const [retryTick, setRetryTick] = useState(0)
  // Miroir synchrone de `sets` : deux saisies rapprochées doivent voir le même état.
  const setsRef = useRef<SessionSet[]>([])
  // Jour des séries affichées : la première lecture d'un jour fait attendre l'écran, une relecture non.
  const shownDay = useRef<string | null>(null)
  // Jour de programme chargé : il accompagne les séries gardées sur l'appareil.
  const programDayRef = useRef<ProgramDay | null>(null)
  // La séance n'est marquée terminée qu'une fois par jour affiché.
  const doneRef = useRef<string | null>(null)
  // Écriture en cours de chaque série : une correction ou une suppression attend sa réponse.
  const inflight = useRef(new Map<string, Promise<boolean>>())
  // Séries en cours de suppression : leur numéro reste pris, et une relecture ne les fait pas revenir.
  const removing = useRef(new Map<string, Slot>())
  // Suppressions en route. La dernière série partie, la séance restée vide part aussi, et avec elle
  // toute série arrivée entre-temps (cascade) : une écriture ne part qu'après celles-ci (J1).
  const deleting = useRef(new Set<Promise<unknown>>())
  // Les suppressions en route, de tout jour : un jour que l'écran ne montre plus se juge en base une
  // fois qu'elles ont abouti.
  const deletionsInFlight = useCallback(() => [...deleting.current], [])
  // Numéros déjà pris pendant cette ouverture de l'app, même s'ils ne sont plus affichés (J2).
  const highest = useRef<HighestNumbers>(new Map())
  // Chaque saisie, chaque écriture et chaque suppression envoyées avancent le compteur : une relecture
  // partie avant ne remplace pas l'écran (J2).
  const revision = useRef(0)
  // Un journal démonté ne renvoie plus rien de lui-même : un autre écran a pu corriger ou supprimer depuis.
  const alive = useRef(true)

  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
    }
  }, [])

  const update = useCallback((next: SessionSet[]) => {
    setsRef.current = next
    setSets(next)
  }, [])

  const mark = useCallback(
    (key: string, change: { sync: SyncState; inDatabase?: boolean }) =>
      update(setsRef.current.map((set) => (set.key === key ? { ...set, ...change } : set))),
    [update],
  )

  /**
   * Prend le numéro de la prochaine série d'un exercice : après le plus grand, affiché, gardé sur
   * l'appareil, en cours de suppression, ou déjà donné ou lu en base pendant cette ouverture de l'app
   * (J2). Un numéro libéré par une suppression qui n'a peut-être pas abouti n'est jamais repris : la
   * nouvelle série ne peut ni écraser une autre, ni être emportée par cette suppression (P4, P5). Un
   * trou dans les numéros ne se voit pas : l'écran compte les séries.
   */
  const takeNumber = useCallback(
    (exerciseId: string) => {
      const taken = [...setsRef.current, ...readUnsynced(day), ...readDeletions(day), ...removing.current.values()]
        .filter((slot) => slot.exerciseId === exerciseId)
        .map((slot) => slot.setNumber)
      const setNumber = Math.max(highest.current.get(highestKey(day, exerciseId)) ?? 0, ...taken) + 1
      noteNumber(highest.current, day, { exerciseId, setNumber })
      return setNumber
    },
    [day],
  )

  useEffect(() => {
    if (!enabled) return
    let active = true
    // La première lecture d'un jour fait attendre l'écran. Une relecture le garde, et son échec
    // n'efface rien : le mode séance reste utilisable hors réseau (M1).
    const first = shownDay.current !== day
    if (first) {
      setLoading(true)
      setError(false)
      if (shownDay.current !== null) {
        // Un autre jour commence (l'app reprise après minuit) : rien de la veille ne reste affiché,
        // ni ne repart sous la date du jour. Ce qu'elle n'a pas envoyé, séries comme suppressions,
        // reste dans la file de son jour, que flushEarlierDays lui envoie ; une suppression de la
        // veille qui échoue ne remet rien à l'écran (J3).
        shownDay.current = null
        programDayRef.current = null
        setProgramDay(null)
        setLastSetAt(null)
        update([])
      }
    }
    setEnded(readEnded(day))
    setDeleteError(null)
    // Une écriture ou une suppression encore en route au départ, ou envoyée pendant la lecture (un
    // renvoi compris), rendrait ce qu'elle trouve plus ancien que l'écran : l'écran reste tel quel.
    const startRevision = revision.current
    const quiet = inflight.current.size === 0 && removing.current.size === 0
    // Une première lecture s'applique même si une suppression en attente part pendant qu'elle lit (un
    // retour du réseau au lancement) : la série supprimée, oubliée de la file entre-temps, ne doit pas
    // revenir de ce qu'elle a lu avant (J2).
    const deletionsAtStart = readDeletions(day)

    async function load() {
      // La séance commencée aujourd'hui, sinon la suivante du programme, n'importe quel jour.
      const [base, stored] = await Promise.all([api.fetchNextProgramDay(day), api.fetchSetsOfDay(day)])
      // Lu en base, un numéro reste pris, même si une relecture plus tard ne le montre plus (J2).
      for (const set of stored) noteNumber(highest.current, day, set)
      const targets = Object.fromEntries(
        (base?.exercises ?? []).map((exercise) => [
          exercise.exerciseId,
          { targetSets: exercise.targetSets, targetReps: exercise.targetReps },
        ]),
      )
      const history = base ? await api.fetchLoadHistory(targets, day) : {}
      if (!active) return

      if (first || (quiet && revision.current === startRevision)) {
        const loadedDay: ProgramDay | null =
          base && {
            ...base,
            exercises: base.exercises.map((exercise) => {
              const entries = history[exercise.exerciseId] ?? []
              // Au poids du corps, l'historique ne sert qu'à la consigne : ni dernière charge ni charge
              // proposée. La consigne parle du haut de la fourchette : sans fourchette (une cible fixe,
              // comme en version 1), il n'y en a pas. Pour un exercice chargé, une séance notée sans
              // charge (load 0) ne compte pas.
              if (!exercise.tracksLoad) {
                const last = entries.at(-1)
                const ranged = exercise.targetRepsMin !== undefined && exercise.targetRepsMin < exercise.targetReps
                return {
                  ...exercise,
                  lastLoad: null,
                  suggestedLoad: null,
                  progressionCue: ranged && last?.allRepsCompleted ? ('bodyweight-top' as const) : null,
                }
              }
              const past = entries.filter((entry) => entry.load > 0)
              // Une charge fixée par une proposition acceptée vaut pour la première séance de
              // la nouvelle version ; ensuite, la règle de progression reprend la main. Une séance
              // compte si elle a été faite sous cette version (ou une plus récente) : celle commencée
              // avant l'acceptation garde l'ancienne version jusqu'au soir, et la charge fixée vaut
              // pour la suivante. Sans version connue, on compare des heures, pas des jours : une
              // proposition acceptée le soir d'une séance vaut pour la suivante.
              const since = Date.parse(base.versionCreatedAt)
              const fixed =
                exercise.targetLoadKg !== null &&
                !past.some((entry) =>
                  entry.versionCreatedAt !== undefined
                    ? Date.parse(entry.versionCreatedAt) >= since
                    : entry.performedAt !== undefined && Date.parse(entry.performedAt) > since,
                )
              // Le pas dépend du matériel : l'haltère seul passe à sa charge possible suivante.
              const suggestion = suggestLoad(past, exercise.equipment, base.dumbbellLoads ?? [])
              return {
                ...exercise,
                lastLoad: past.length > 0 ? past[past.length - 1].load : null,
                suggestedLoad: fixed ? exercise.targetLoadKg : suggestion.load,
                progressionCue: !fixed && suggestion.atMax ? ('dumbbell-max' as const) : null,
              }
            }),
          }
        programDayRef.current = loadedDay
        setProgramDay(loadedDay)

        // Séries restées sur l'appareil : inconnues de la base, ou corrigées sans être réécrites.
        // Une série dont la suppression attend sur l'appareil ne revient pas.
        const local = readUnsynced(day)
        const deletions = [...readDeletions(day), ...deletionsAtStart]
        const present = stored.filter((remote) => !deletions.some((deletion) => sameSlot(deletion, remote)))
        // Relue, une série affichée garde sa clé : une correction ouverte sur elle la retrouve.
        const keyOf = (slot: Slot) =>
          (first ? undefined : setsRef.current.find((set) => sameSlot(set, slot))?.key) ?? newKey()
        const merged: SessionSet[] = present.map((remote) => {
          const edited = local.find(
            (item) => sameSlot(item, remote) && (item.loadKg !== remote.loadKg || item.reps !== remote.reps),
          )
          const values = edited ?? remote
          const fields = { exerciseId: values.exerciseId, setNumber: values.setNumber, loadKg: values.loadKg, reps: values.reps }
          // Corrigée ou non, la série est en base : la supprimer devra la supprimer en base.
          return { ...fields, key: keyOf(fields), sync: edited ? 'failed' : 'synced', inDatabase: true }
        })
        // Ce que la base a déjà, avec les mêmes valeurs, n'a plus à rester sur l'appareil.
        for (const item of local) {
          if (present.some((remote) => sameValues(item, remote))) forgetQueued(day, item)
        }
        const leftover = local.filter(
          (item) =>
            !present.some((remote) => sameSlot(item, remote)) &&
            !deletions.some((deletion) => sameSlot(deletion, item)),
        )
        shownDay.current = day
        update([
          ...merged,
          ...leftover.map(({ exerciseId, setNumber, loadKg, reps }) => ({
            exerciseId,
            setNumber,
            loadKg,
            reps,
            key: keyOf({ exerciseId, setNumber }),
            sync: 'failed' as const,
          })),
        ])

        const times = stored.flatMap((set) => (set.performedAt ? [set.performedAt] : []))
        setLastSetAt(times.length > 0 ? times.reduce((latest, time) => (Date.parse(time) > Date.parse(latest) ? time : latest)) : null)
      }
      // Rien à toucher : ce qui est resté sur l'appareil repart tout seul.
      if (setsRef.current.some((set) => set.sync === 'failed') || readDeletions(day).length > 0) {
        setRetryTick((count) => count + 1)
      }
      // Les séries d'un jour précédent (séance finie hors réseau, puis minuit) partent aussi, sans
      // retenir l'écran : un envoi en suspens ne bloque jamais le chargement. Si des séries partent
      // et qu'aucune n'est encore notée aujourd'hui, la séance du jour se choisit à nouveau, sur
      // un historique complet ; Aujourd'hui relit ses séances (revue du 30/11).
      void flushEarlierDays(day, deletionsInFlight).then((flushed) => {
        if (!active) return
        setQueuedElsewhere(flushed.remaining)
        if (flushed.changed > 0) {
          setEarlierSent((count) => count + 1)
          if (setsRef.current.length === 0) setAttempt((count) => count + 1)
        }
      })
    }

    load()
      .catch(() => {
        // Une première lecture ratée n'est pas un jour de repos : on le dit, et on propose de
        // réessayer. Une relecture ratée garde ce qui est affiché.
        if (active && first) setError(true)
      })
      .finally(() => {
        if (active) setLoading(false)
      })

    return () => {
      active = false
    }
  }, [day, attempt, enabled, update, deletionsInFlight])

  const reload = useCallback(() => setAttempt((count) => count + 1), [])

  /** Écrit une série ; vrai si elle est en base. Les corrections et suppressions attendent cette réponse. */
  const send = useCallback(
    (set: SessionSet): Promise<boolean> => {
      // Une réponse peut arriver après minuit, ou une fois la série supprimée : elle ne touche
      // alors qu'à la file de son propre jour, jamais aux séries affichées.
      const shown = () => setsRef.current.some((candidate) => candidate.key === set.key)
      // Seules les suppressions déjà en route sont attendues : aucune attente en cercle (J1).
      const deletions = [...deleting.current]
      revision.current += 1
      const writing = (async () => {
        if (!programDay) return false
        if (deletions.length > 0) await Promise.allSettled(deletions)
        try {
          await api.saveSet({
            day,
            programDayId: programDay.id,
            exerciseId: set.exerciseId,
            setNumber: set.setNumber,
            loadKg: set.loadKg,
            reps: set.reps,
          })
          // La base a ces valeurs ; une correction faite depuis reste sur l'appareil.
          forgetQueued(day, set)
          if (!shown()) {
            // L'écran est passé à un autre jour (une réponse après minuit) : la séance se juge en base.
            // Retirée de l'écran le jour même, la série est en cours de suppression : rien ne change.
            // Jugée sans être attendue : le jugement attend les suppressions en route, et une suppression
            // partie depuis attend cette écriture (J1).
            if (shownDay.current !== day) void markDoneIfCompleteInBase(day, programDay.id, deletionsInFlight)
            return true
          }
          mark(set.key, { sync: 'synced', inDatabase: true })
          if (doneRef.current !== day && isComplete(programDay, setsRef.current)) {
            doneRef.current = day
            // Sans incidence sur la saisie : un échec laisse la séance « partielle », comptée quand même.
            api.markSessionDone({ day, programDayId: programDay.id }).catch(() => {
              doneRef.current = null
            })
          }
          return true
        } catch {
          // La série reste à l'écran, marquée non synchronisée, et sur l'appareil, pour être
          // renvoyée plus tard ; un autre jour, elle reste dans la file du sien.
          if (shown()) mark(set.key, { sync: 'failed' })
          return false
        }
      })()
      inflight.current.set(set.key, writing)
      void writing.finally(() => {
        if (inflight.current.get(set.key) === writing) inflight.current.delete(set.key)
      })
      return writing
    },
    [day, programDay, mark, deletionsInFlight],
  )

  /**
   * Une suppression faite en base a rendu la séance terminée incomplète : elle repasse « partielle »,
   * sauf si elle est de nouveau complète (une série refaite entre-temps). Le jour affiché se juge à
   * l'écran ; un autre (l'app reprise après minuit, ou pendant sa première lecture) se juge en base.
   */
  const markPartialUnlessComplete = useCallback((forDay: string, programDayId: string) => {
    // Le jour de programme affiché, si l'écran montre cette séance.
    const onScreen = () => {
      const shownProgramDay = programDayRef.current
      return shownDay.current === forDay && shownProgramDay?.id === programDayId ? shownProgramDay : null
    }
    void (async () => {
      const shown = onScreen()
      const complete = shown
        ? isCompleteInBase(shown, setsRef.current)
        : await completeInBase(forDay, programDayId).catch(() => false)
      if (complete) return
      // Le jour a pu s'afficher pendant la relecture de la base (première lecture d'une app relancée) :
      // l'écran, qui a pu renvoyer depuis une série et marquer la séance terminée, décide alors.
      const shownSince = shown ? null : onScreen()
      if (shownSince && isCompleteInBase(shownSince, setsRef.current)) return
      if (doneRef.current === forDay) doneRef.current = null
      await api.markSessionPartial({ day: forDay, programDayId }).catch(() => {})
    })()
  }, [])

  /**
   * Envoie une suppression après les écritures déjà en route, et la fait attendre aux écritures
   * suivantes : la séance qu'elle viderait n'emporte aucune série arrivée entre-temps (J1).
   */
  const startDeletion = useCallback(<T>(run: () => Promise<T>): Promise<T> => {
    const writes = [...inflight.current.values()]
    const deletion = writes.length > 0 ? Promise.allSettled(writes).then(run) : run()
    deleting.current.add(deletion)
    const done = () => deleting.current.delete(deletion)
    deletion.then(done, done)
    return deletion
  }, [])

  const logSet = useCallback(
    async (input: SetInput) => {
      checkValues(input.loadKg, input.reps)
      const set: SessionSet = { ...input, key: newKey(), setNumber: takeNumber(input.exerciseId), sync: 'pending' }

      // Optimiste : la série s'affiche avant toute réponse du réseau, et reste sur l'appareil jusqu'à elle.
      revision.current += 1
      keepQueued(day, toQueued(set, programDayRef.current?.id))
      update([...setsRef.current, set])
      setLastSetAt(new Date().toISOString())
      // Une série de plus reprend une séance arrêtée.
      writeEnded(day, false)
      setEnded(false)
      await send(set)
    },
    [day, takeNumber, send, update],
  )

  const updateSet = useCallback(
    async (key: string, change: { loadKg: number | null; reps: number }) => {
      checkValues(change.loadKg, change.reps)
      const shown = setsRef.current.find((set) => set.key === key)
      if (!shown) return
      // Gardée sur l'appareil dès « Enregistrer », avant toute attente : si l'écriture précédente ne
      // répond qu'une fois l'écran passé à un autre jour (l'app reprise après minuit), la correction
      // attend dans la file de son jour, que flushEarlierDays envoie. La réponse de l'écriture
      // précédente ne retire de la file que ses propres valeurs ; une suppression l'en retire.
      keepQueued(day, toQueued({ ...shown, ...change }, programDayRef.current?.id))
      // L'écriture précédente de cette série d'abord : la dernière valeur doit l'emporter.
      const previous = inflight.current.get(key)
      if (previous) await previous
      const current = setsRef.current.find((set) => set.key === key)
      if (!current) return
      const next: SessionSet = { ...current, ...change, sync: 'pending' }
      revision.current += 1
      keepQueued(day, toQueued(next, programDayRef.current?.id))
      update(setsRef.current.map((set) => (set.key === key ? next : set)))
      await send(next)
    },
    [day, send, update],
  )

  const deleteLastSet = useCallback(
    async (exerciseId: string) => {
      if (!programDay) return
      const shown = setsRef.current
      const target = shown
        .filter((set) => set.exerciseId === exerciseId)
        .reduce<SessionSet | null>((last, set) => (!last || set.setNumber > last.setNumber ? set : last), null)
      if (!target) return
      setDeleteError(null)
      const slot: Slot = { exerciseId, setNumber: target.setNumber }
      const id = slotId(slot)
      const position = shown.indexOf(target)
      // Terminée en base, la séance ne l'est plus sans cette série : elle repassera « partielle » une
      // fois la suppression faite, et une suppression remise à plus tard (iPhone verrouillé, minuit)
      // emporte ce changement de statut avec elle.
      const partial =
        isCompleteInBase(programDay, shown) && !isCompleteInBase(programDay, shown.filter((set) => set.key !== target.key))
      const pendingDeletion: PendingDeletion = { programDayId: programDay.id, ...slot, ...(partial ? { partial } : {}) }
      // Pas encore sûre d'être en base : la suppression est notée sur l'appareil, pour être faite
      // même si l'app est fermée d'ici là (M4).
      const known = target.sync === 'synced' || target.inDatabase === true
      if (!known) keepDeletion(day, pendingDeletion)
      // Optimiste : la série quitte l'écran et l'appareil tout de suite, et son numéro reste pris.
      // Une série validée entre-temps, ou un second « Annuler », vise une autre série (P4).
      revision.current += 1
      removing.current.set(id, slot)
      update(shown.filter((set) => set.key !== target.key))
      dropQueued(day, slot)

      // Une série encore en vol : on ne sait qu'à sa réponse si elle est en base.
      const pending = inflight.current.get(target.key)
      let landed = false
      const deletion = startDeletion(async () => {
        landed = pending ? await pending : false
        await api.deleteSet({ day, programDayId: programDay.id, ...slot })
      })
      try {
        try {
          await deletion
          forgetDeletion(day, slot)
          freeNumber(highest.current, day, slot)
        } catch {
          if (known || landed) {
            if (shownDay.current !== day) {
              // Un autre jour est affiché (l'app reprise après minuit) : rien ne revient à l'écran, et
              // la suppression attend dans la file de son jour, que flushEarlierDays envoie (J3).
              keepDeletion(day, pendingDeletion)
              return
            }
            if (document.visibilityState === 'visible') {
              // En base, et pas supprimée (ou réponse perdue) : la série revient à l'écran, et le dit.
              forgetDeletion(day, slot)
              // Une écriture partie avant la suppression (correction, renvoi) a échoué pendant ce temps,
              // sans pouvoir marquer la série, déjà retirée : elle revient « non synchronisée »,
              // comptée, proposée à « Renvoyer » et renvoyée au retour du réseau, jamais « en cours ».
              const back: SessionSet = landed
                ? { ...target, sync: 'synced', inDatabase: true }
                : target.sync === 'synced'
                  ? target
                  : { ...target, sync: 'failed' }
              const restored = [...setsRef.current]
              restored.splice(Math.min(position, restored.length), 0, back)
              update(restored)
              if (back.sync !== 'synced') keepQueued(day, toQueued(back, programDay.id))
              setDeleteError(DELETE_ERROR)
              return
            }
            // L'app est en arrière-plan (téléphone verrouillé) : personne ne verrait la série revenir,
            // et le changement de jour de la reprise, s'il passe minuit, l'effacerait avec son message.
            // La suppression attend dans la file de son jour : le retour dans l'app la renvoie, ou
            // flushEarlierDays après minuit (J3).
            keepDeletion(day, pendingDeletion)
          }
          // Jamais confirmée en base : elle reste retirée de l'iPhone, et sa suppression en base
          // repart avec les séries en attente. Remise à plus tard, la suppression emporte le
          // changement de statut de la séance : rien ne change en base d'ici là.
          return
        }
        if (partial) markPartialUnlessComplete(day, programDay.id)
      } finally {
        removing.current.delete(id)
      }
    },
    [day, programDay, update, startDeletion, markPartialUnlessComplete],
  )

  const endSession = useCallback(() => {
    writeEnded(day, true)
    setEnded(true)
  }, [day])

  const retryFailed = useCallback(async () => {
    // Chaque série est relue à son tour : corrigée ou supprimée pendant un renvoi lent, c'est son
    // état du moment qui part, ou rien (P2, P3).
    const failed = setsRef.current.filter((candidate) => candidate.sync === 'failed').map((set) => set.key)
    for (const key of failed) {
      if (!alive.current) return
      const set = setsRef.current.find((candidate) => candidate.key === key)
      if (!set || set.sync !== 'failed') continue
      mark(key, { sync: 'pending' })
      await send(set)
    }
    // Les annulations restées sur l'appareil ; celle encore en cours s'en charge elle-même.
    for (const deletion of readDeletions(day)) {
      const id = slotId(deletion)
      if (!alive.current) return
      if (removing.current.has(id)) continue
      // Un autre renvoi (retour du réseau et retour dans l'app en même temps), ou « Annuler », a pu
      // la faire depuis la lecture de la file : la renvoyer supprimerait la série qui a repris son
      // numéro, libéré par cette suppression confirmée.
      if (!readDeletions(day).some((item) => sameSlot(item, deletion))) continue
      removing.current.set(id, deletion)
      revision.current += 1
      try {
        if (await startDeletion(() => sendDeletion(day, deletion))) {
          freeNumber(highest.current, day, deletion)
          // Remise à plus tard, la suppression rend la séance incomplète : elle repasse « partielle »,
          // comme après une suppression faite aussitôt.
          if (deletion.partial) markPartialUnlessComplete(day, deletion.programDayId)
        }
      } finally {
        removing.current.delete(id)
      }
    }
    // Les jours précédents aussi, s'il en reste.
    const flushed = await flushEarlierDays(day, deletionsInFlight)
    if (!alive.current) return
    setQueuedElsewhere(flushed.remaining)
    if (flushed.changed > 0) {
      setEarlierSent((count) => count + 1)
      // Sans série aujourd'hui, la séance du jour se choisit à nouveau, sur l'historique complet.
      if (setsRef.current.length === 0) setAttempt((count) => count + 1)
    }
  }, [day, mark, send, startDeletion, markPartialUnlessComplete, deletionsInFlight])

  // Le renvoi le plus récent : les écouteurs et le chargement l'appellent sans le capturer.
  const retryLatest = useRef(retryFailed)
  useEffect(() => {
    retryLatest.current = retryFailed
  })

  // Après un chargement qui a trouvé des séries en échec (le jour de programme est alors connu).
  useEffect(() => {
    if (retryTick > 0) void retryLatest.current()
  }, [retryTick])

  // Retour du réseau, retour dans l'app : ce qui attend repart, sans geste (revue finale).
  useEffect(() => {
    if (!enabled) return
    const retry = () => {
      if (document.visibilityState !== 'visible') return
      void retryLatest.current()
    }
    window.addEventListener('online', retry)
    document.addEventListener('visibilitychange', retry)
    return () => {
      window.removeEventListener('online', retry)
      document.removeEventListener('visibilitychange', retry)
    }
  }, [enabled])

  return useMemo(
    () => ({
      loading,
      error,
      reload,
      day: programDay,
      sets,
      logSet,
      retryFailed,
      updateSet,
      deleteLastSet,
      deleteError,
      ended,
      endSession,
      lastSetAt,
      queuedElsewhere,
      earlierSent,
    }),
    [
      loading,
      error,
      reload,
      programDay,
      sets,
      logSet,
      retryFailed,
      updateSet,
      deleteLastSet,
      deleteError,
      ended,
      endSession,
      lastSetAt,
      queuedElsewhere,
      earlierSent,
    ],
  )
}
