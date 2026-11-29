import { useCallback, useEffect, useRef, useState } from 'react'
import { nextLoad } from '../../lib/domain/progression'
import { parisDay, parisWeekday } from '../../lib/domain/week'
import * as api from './sessionApi'
import type { ProgramDay, SessionLog, SessionSet, SetInput, SyncState } from './types'

/** Pas d'augmentation de charge proposé par la règle de progression, en kg. */
const LOAD_INCREMENT_KG = 2.5

let nextKey = 0
const newKey = () => `set-${++nextKey}`

type UnsyncedSet = Pick<SessionSet, 'exerciseId' | 'setNumber' | 'loadKg' | 'reps'>

// Les séries pas encore écrites en base sont gardées sur l'appareil : elles survivent
// à un changement d'onglet ou à un rechargement, tant qu'elles ne sont pas synchronisées.
const storageKey = (day: string) => `suivi-sport:series-non-synchronisees:${day}`

function readUnsynced(day: string): UnsyncedSet[] {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(storageKey(day)) ?? '[]')
    return Array.isArray(parsed) ? (parsed as UnsyncedSet[]) : []
  } catch {
    return []
  }
}

function writeUnsynced(day: string, sets: SessionSet[]) {
  const unsynced = sets
    .filter((set) => set.sync !== 'synced')
    .map(({ exerciseId, setNumber, loadKg, reps }) => ({ exerciseId, setNumber, loadKg, reps }))
  try {
    if (unsynced.length === 0) localStorage.removeItem(storageKey(day))
    else localStorage.setItem(storageKey(day), JSON.stringify(unsynced))
  } catch {
    // Stockage indisponible (navigation privée, quota) : on garde au moins l'état en mémoire.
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

export function useSessionLog(date: Date): SessionLog {
  const day = parisDay(date)
  const weekday = parisWeekday(date)

  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const [programDay, setProgramDay] = useState<ProgramDay | null>(null)
  const [sets, setSets] = useState<SessionSet[]>([])
  // Miroir synchrone de `sets` : deux saisies rapprochées doivent voir le même état.
  const setsRef = useRef<SessionSet[]>([])
  // La séance n'est marquée terminée qu'une fois par jour affiché.
  const doneRef = useRef<string | null>(null)

  const update = useCallback(
    (next: SessionSet[]) => {
      setsRef.current = next
      setSets(next)
      writeUnsynced(day, next)
    },
    [day],
  )

  const mark = useCallback(
    (key: string, sync: SyncState) =>
      update(setsRef.current.map((set) => (set.key === key ? { ...set, sync } : set))),
    [update],
  )

  useEffect(() => {
    let active = true
    setLoading(true)
    setError(false)

    async function load() {
      const base = await api.fetchProgramDay(weekday)
      const stored = await api.fetchSetsOfDay(day)
      const targets = Object.fromEntries(
        (base?.exercises ?? []).map((exercise) => [
          exercise.exerciseId,
          { targetSets: exercise.targetSets, targetReps: exercise.targetReps },
        ]),
      )
      const history = base ? await api.fetchLoadHistory(targets, day) : {}
      if (!active) return

      setProgramDay(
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
              suggestedLoad: fixed ? exercise.targetLoadKg : nextLoad(past, LOAD_INCREMENT_KG),
            }
          }),
        },
      )

      // Séries restées sur l'appareil et inconnues de la base : à renvoyer.
      const leftover = readUnsynced(day).filter(
        (local) => !stored.some((remote) => sameSlot(local, remote)),
      )
      update([
        ...stored.map((set) => ({ ...set, key: newKey(), sync: 'synced' as const })),
        ...leftover.map((set) => ({ ...set, key: newKey(), sync: 'failed' as const })),
      ])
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
  }, [day, weekday, attempt, update])

  const reload = useCallback(() => setAttempt((count) => count + 1), [])

  const send = useCallback(
    async (set: SessionSet) => {
      if (!programDay) return
      try {
        await api.saveSet({
          day,
          programDayId: programDay.id,
          exerciseId: set.exerciseId,
          setNumber: set.setNumber,
          loadKg: set.loadKg,
          reps: set.reps,
        })
        mark(set.key, 'synced')
        if (doneRef.current !== day && isComplete(programDay, setsRef.current)) {
          doneRef.current = day
          // Sans incidence sur la saisie : un échec laisse la séance « partielle », comptée quand même.
          api.markSessionDone({ day, programDayId: programDay.id }).catch(() => {
            doneRef.current = null
          })
        }
      } catch {
        // La série reste à l'écran, marquée non synchronisée, pour être renvoyée plus tard.
        mark(set.key, 'failed')
      }
    },
    [day, programDay, mark],
  )

  const logSet = useCallback(
    async (input: SetInput) => {
      if (input.loadKg !== null && !(input.loadKg > 0)) {
        throw new Error('La charge doit être supérieure à 0.')
      }
      if (!(input.reps > 0)) throw new Error('Les répétitions doivent être supérieures à 0.')

      const setNumber =
        setsRef.current.filter((set) => set.exerciseId === input.exerciseId).length + 1
      const set: SessionSet = { ...input, key: newKey(), setNumber, sync: 'pending' }

      // Optimiste : la série s'affiche avant toute réponse du réseau.
      update([...setsRef.current, set])
      await send(set)
    },
    [send, update],
  )

  const retryFailed = useCallback(async () => {
    for (const set of setsRef.current.filter((candidate) => candidate.sync === 'failed')) {
      mark(set.key, 'pending')
      await send(set)
    }
  }, [mark, send])

  return { loading, error, reload, day: programDay, sets, logSet, retryFailed }
}
