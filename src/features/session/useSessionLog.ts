import { useCallback, useEffect, useRef, useState } from 'react'
import { loadStep, nextLoad } from '../../lib/domain/progression'
import { isoWeekday, parisDay } from '../../lib/domain/week'
import * as api from './sessionApi'
import type { ProgramDay, SessionLog, SessionSet, SetInput, SyncState } from './types'

let nextKey = 0
const newKey = () => `set-${++nextKey}`

/** Série gardée sur l'appareil ; son jour de programme permet de l'envoyer un autre jour. */
type UnsyncedSet = Pick<SessionSet, 'exerciseId' | 'setNumber' | 'loadKg' | 'reps'> & { programDayId?: string }

// Les séries pas encore écrites en base sont gardées sur l'appareil : elles survivent
// à un changement d'onglet ou à un rechargement, tant qu'elles ne sont pas synchronisées.
const QUEUE_PREFIX = 'suivi-sport:series-non-synchronisees:'
const storageKey = (day: string) => `${QUEUE_PREFIX}${day}`
// Une séance arrêtée avant la fin l'est pour la journée (conception, §8.3).
const endedKey = (day: string) => `suivi-sport:seance-arretee:${day}`

const DELETE_ERROR = 'La série n’a pas été supprimée. Vérifiez le réseau, puis réessayez.'

function readUnsynced(day: string): UnsyncedSet[] {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(storageKey(day)) ?? '[]')
    return Array.isArray(parsed) ? (parsed as UnsyncedSet[]) : []
  } catch {
    return []
  }
}

function storeUnsynced(day: string, unsynced: UnsyncedSet[]) {
  try {
    if (unsynced.length === 0) localStorage.removeItem(storageKey(day))
    else localStorage.setItem(storageKey(day), JSON.stringify(unsynced))
  } catch {
    // Stockage indisponible (navigation privée, quota) : on garde au moins l'état en mémoire.
  }
}

function writeUnsynced(day: string, sets: SessionSet[], programDayId: string | undefined) {
  storeUnsynced(
    day,
    sets
      .filter((set) => set.sync !== 'synced')
      .map(({ exerciseId, setNumber, loadKg, reps }) => ({ exerciseId, setNumber, loadKg, reps, programDayId })),
  )
}

const sameValues = (a: UnsyncedSet, b: UnsyncedSet) =>
  a.exerciseId === b.exerciseId && a.setNumber === b.setNumber && a.loadKg === b.loadKg && a.reps === b.reps

/** Retire de la file d'un jour une série désormais en base (une correction plus récente reste). */
function forgetQueued(day: string, set: UnsyncedSet) {
  storeUnsynced(
    day,
    readUnsynced(day).filter((queued) => !sameValues(queued, set)),
  )
}

/** Jours antérieurs à `today` dont l'appareil garde des séries. */
function earlierQueuedDays(today: string): string[] {
  try {
    return Object.keys(localStorage)
      .filter((key) => key.startsWith(QUEUE_PREFIX))
      .map((key) => key.slice(QUEUE_PREFIX.length))
      .filter((day) => day < today)
  } catch {
    return []
  }
}

// Un seul envoi des jours précédents à la fois, même si Aujourd'hui et le mode séance le demandent.
let flushing: Promise<{ sent: number; remaining: number }> | null = null

/**
 * Envoie les séries restées sur l'appareil des jours précédents (une séance finie hors réseau,
 * puis minuit) ; rend combien sont parties et combien restent à envoyer. Une ancienne série sans
 * jour de programme prend celui de son jour de la semaine.
 */
function flushEarlierDays(today: string): Promise<{ sent: number; remaining: number }> {
  if (flushing) return flushing
  const run = (async () => {
    let sent = 0
    let remaining = 0
    for (const day of earlierQueuedDays(today)) {
      let fallbackId: string | null | undefined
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
          sent++
        } catch {
          remaining++
        }
      }
    }
    return { sent, remaining }
  })()
  flushing = run
  void run.finally(() => {
    if (flushing === run) flushing = null
  })
  return run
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

const sameSlot = (a: UnsyncedSet, b: UnsyncedSet) =>
  a.exerciseId === b.exerciseId && a.setNumber === b.setNumber

/** Chaque exercice du jour a au moins ses séries prévues, toutes écrites en base. */
const isComplete = (day: ProgramDay, sets: SessionSet[]) =>
  day.exercises.every(
    (exercise) =>
      sets.filter((set) => set.exerciseId === exercise.exerciseId && set.sync === 'synced').length >=
      exercise.targetSets,
  )

function checkValues(loadKg: number | null, reps: number) {
  if (loadKg !== null && !(loadKg > 0)) throw new Error('La charge doit être supérieure à 0.')
  if (!(reps > 0)) throw new Error('Les répétitions doivent être supérieures à 0.')
}

export function useSessionLog(date: Date): SessionLog {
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
  // Jour de programme chargé : il accompagne les séries gardées sur l'appareil.
  const programDayRef = useRef<ProgramDay | null>(null)
  // La séance n'est marquée terminée qu'une fois par jour affiché.
  const doneRef = useRef<string | null>(null)
  // Écriture en cours de chaque série : une correction ou une suppression attend sa réponse.
  const inflight = useRef(new Map<string, Promise<boolean>>())
  // Suppression en cours : une série validée entre-temps attend de connaître son numéro.
  const deleting = useRef<Promise<void> | null>(null)

  const update = useCallback(
    (next: SessionSet[]) => {
      setsRef.current = next
      setSets(next)
      writeUnsynced(day, next, programDayRef.current?.id)
    },
    [day],
  )

  const mark = useCallback(
    (key: string, change: { sync: SyncState; inDatabase?: boolean }) =>
      update(setsRef.current.map((set) => (set.key === key ? { ...set, ...change } : set))),
    [update],
  )

  useEffect(() => {
    let active = true
    setLoading(true)
    setError(false)
    setEnded(readEnded(day))
    setDeleteError(null)

    async function load() {
      // La séance commencée aujourd'hui, sinon la suivante du programme, n'importe quel jour.
      const [base, stored] = await Promise.all([api.fetchNextProgramDay(day), api.fetchSetsOfDay(day)])
      const targets = Object.fromEntries(
        (base?.exercises ?? []).map((exercise) => [
          exercise.exerciseId,
          { targetSets: exercise.targetSets, targetReps: exercise.targetReps },
        ]),
      )
      const history = base ? await api.fetchLoadHistory(targets, day) : {}
      if (!active) return

      const loadedDay: ProgramDay | null =
        base && {
          ...base,
          exercises: base.exercises.map((exercise) => {
            const past = history[exercise.exerciseId] ?? []
            // Une charge fixée par une proposition acceptée vaut pour la première séance de
            // la nouvelle version ; ensuite, la règle de progression reprend la main. On
            // compare des heures, pas des jours : une proposition acceptée le soir d'une
            // séance vaut pour la suivante.
            const since = Date.parse(base.versionCreatedAt)
            const fixed =
              exercise.targetLoadKg !== null &&
              !past.some((entry) => entry.performedAt !== undefined && Date.parse(entry.performedAt) > since)
            return {
              ...exercise,
              lastLoad: past.length > 0 ? past[past.length - 1].load : null,
              // Le pas dépend du matériel : un haltère n'avance pas forcément comme une machine.
              suggestedLoad: fixed ? exercise.targetLoadKg : nextLoad(past, loadStep(exercise.equipment)),
            }
          }),
        }
      programDayRef.current = loadedDay
      setProgramDay(loadedDay)

      // Séries restées sur l'appareil : inconnues de la base, ou corrigées sans être réécrites.
      const local = readUnsynced(day)
      const merged: SessionSet[] = stored.map((remote) => {
        const edited = local.find(
          (item) => sameSlot(item, remote) && (item.loadKg !== remote.loadKg || item.reps !== remote.reps),
        )
        const values = edited ?? remote
        const fields = { exerciseId: values.exerciseId, setNumber: values.setNumber, loadKg: values.loadKg, reps: values.reps }
        // Corrigée ou non, la série est en base : la supprimer devra la supprimer en base.
        return { ...fields, key: newKey(), sync: edited ? 'failed' : 'synced', inDatabase: true }
      })
      const leftover = local.filter((item) => !stored.some((remote) => sameSlot(item, remote)))
      const next = [
        ...merged,
        ...leftover.map(({ exerciseId, setNumber, loadKg, reps }) => ({
          exerciseId,
          setNumber,
          loadKg,
          reps,
          key: newKey(),
          sync: 'failed' as const,
        })),
      ]
      update(next)
      // Rien à toucher : ce qui est resté sur l'appareil repart tout seul.
      if (next.some((set) => set.sync === 'failed')) setRetryTick((count) => count + 1)
      // Les séries d'un jour précédent (séance finie hors réseau, puis minuit) partent aussi, sans
      // retenir l'écran : un envoi en suspens ne bloque jamais le chargement. Si des séries partent
      // et qu'aucune n'est encore notée aujourd'hui, la séance du jour se choisit à nouveau, sur
      // un historique complet ; Aujourd'hui relit ses séances (revue du 30/11).
      void flushEarlierDays(day).then((flushed) => {
        if (!active) return
        setQueuedElsewhere(flushed.remaining)
        if (flushed.sent > 0) {
          setEarlierSent((count) => count + 1)
          if (setsRef.current.length === 0) setAttempt((count) => count + 1)
        }
      })

      const times = stored.flatMap((set) => (set.performedAt ? [set.performedAt] : []))
      setLastSetAt(times.length > 0 ? times.reduce((latest, time) => (Date.parse(time) > Date.parse(latest) ? time : latest)) : null)
    }

    load()
      .catch(() => {
        // Une lecture ratée n'est pas un jour de repos : on le dit, et on propose de réessayer.
        if (active) setError(true)
      })
      .finally(() => {
        if (active) setLoading(false)
      })

    return () => {
      active = false
    }
  }, [day, attempt, update])

  const reload = useCallback(() => setAttempt((count) => count + 1), [])

  /** Écrit une série ; vrai si elle est en base. Les corrections et suppressions attendent cette réponse. */
  const send = useCallback(
    (set: SessionSet): Promise<boolean> => {
      // Une réponse peut arriver après minuit, quand l'écran montre déjà un autre jour : elle ne
      // touche alors qu'à la file de son propre jour, jamais aux séries affichées.
      const shown = () => setsRef.current.some((candidate) => candidate.key === set.key)
      const writing = (async () => {
        if (!programDay) return false
        try {
          await api.saveSet({
            day,
            programDayId: programDay.id,
            exerciseId: set.exerciseId,
            setNumber: set.setNumber,
            loadKg: set.loadKg,
            reps: set.reps,
          })
          if (!shown()) {
            forgetQueued(day, set)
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
          // La série reste à l'écran, marquée non synchronisée, pour être renvoyée plus tard ;
          // un autre jour, elle reste dans la file du sien, envoyée au prochain chargement.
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
    [day, programDay, mark],
  )

  const logSet = useCallback(
    async (input: SetInput) => {
      checkValues(input.loadKg, input.reps)
      // Une suppression en cours libère un numéro : on l'attend avant de numéroter.
      if (deleting.current) await deleting.current

      const setNumber =
        setsRef.current.filter((set) => set.exerciseId === input.exerciseId).length + 1
      const set: SessionSet = { ...input, key: newKey(), setNumber, sync: 'pending' }

      // Optimiste : la série s'affiche avant toute réponse du réseau.
      update([...setsRef.current, set])
      setLastSetAt(new Date().toISOString())
      // Une série de plus reprend une séance arrêtée.
      writeEnded(day, false)
      setEnded(false)
      await send(set)
    },
    [day, send, update],
  )

  const updateSet = useCallback(
    async (key: string, change: { loadKg: number | null; reps: number }) => {
      checkValues(change.loadKg, change.reps)
      // L'écriture précédente de cette série d'abord : la dernière valeur doit l'emporter.
      const previous = inflight.current.get(key)
      if (previous) await previous
      const current = setsRef.current.find((set) => set.key === key)
      if (!current) return
      const next: SessionSet = { ...current, ...change, sync: 'pending' }
      update(setsRef.current.map((set) => (set.key === key ? next : set)))
      await send(next)
    },
    [send, update],
  )

  const deleteLastSet = useCallback(
    async (exerciseId: string) => {
      if (!programDay) return
      const target = setsRef.current
        .filter((set) => set.exerciseId === exerciseId)
        .reduce<SessionSet | null>((last, set) => (!last || set.setNumber > last.setNumber ? set : last), null)
      if (!target) return
      setDeleteError(null)

      const removal = (async () => {
        // Une série encore en vol : on ne sait qu'à sa réponse si elle est en base. Une série lue
        // en base dont la correction a échoué y est toujours, avec ses anciennes valeurs.
        const pending = inflight.current.get(target.key)
        const landed = pending ? await pending : false
        const latest = setsRef.current.find((set) => set.key === target.key) ?? target
        const written = landed || latest.sync === 'synced' || latest.inDatabase === true
        const wasComplete = isComplete(programDay, setsRef.current)
        if (written) {
          try {
            await api.deleteSet({ day, programDayId: programDay.id, exerciseId, setNumber: target.setNumber })
          } catch {
            setDeleteError(DELETE_ERROR)
            return
          }
        }
        // Sinon elle n'existait que sur l'appareil : la retirer de la file suffit.
        update(setsRef.current.filter((set) => set.key !== target.key))
        if (wasComplete && !isComplete(programDay, setsRef.current)) {
          doneRef.current = null
          api.markSessionPartial({ day, programDayId: programDay.id }).catch(() => {})
        }
      })()

      deleting.current = removal
      try {
        await removal
      } finally {
        if (deleting.current === removal) deleting.current = null
      }
    },
    [day, programDay, update],
  )

  const endSession = useCallback(() => {
    writeEnded(day, true)
    setEnded(true)
  }, [day])

  const retryFailed = useCallback(async () => {
    for (const set of setsRef.current.filter((candidate) => candidate.sync === 'failed')) {
      mark(set.key, { sync: 'pending' })
      await send(set)
    }
    // Les jours précédents aussi, s'il en reste.
    const flushed = await flushEarlierDays(day)
    setQueuedElsewhere(flushed.remaining)
    if (flushed.sent > 0) {
      setEarlierSent((count) => count + 1)
      // Sans série aujourd'hui, la séance du jour se choisit à nouveau, sur l'historique complet.
      if (setsRef.current.length === 0) setAttempt((count) => count + 1)
    }
  }, [day, mark, send])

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
  }, [])

  return {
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
  }
}
