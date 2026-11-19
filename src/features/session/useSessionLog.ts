import { useCallback, useEffect, useRef, useState } from 'react'
import { nextLoad } from '../../lib/domain/progression'
import { parisDay, parisWeekday } from '../../lib/domain/week'
import * as api from './sessionApi'
import type { ProgramDay, SessionLog, SessionSet, SetInput, SyncState } from './types'

/** Pas d'augmentation de charge proposé par la règle de progression, en kg. */
const LOAD_INCREMENT_KG = 2.5

let nextKey = 0
const newKey = () => `set-${++nextKey}`

export function useSessionLog(date: Date): SessionLog {
  const day = parisDay(date)
  const weekday = parisWeekday(date)

  const [loading, setLoading] = useState(true)
  const [programDay, setProgramDay] = useState<ProgramDay | null>(null)
  const [sets, setSets] = useState<SessionSet[]>([])
  // Miroir synchrone de `sets` : deux saisies rapprochées doivent voir le même état.
  const setsRef = useRef<SessionSet[]>([])

  const update = useCallback((next: SessionSet[]) => {
    setsRef.current = next
    setSets(next)
  }, [])

  const mark = useCallback(
    (key: string, sync: SyncState) =>
      update(setsRef.current.map((set) => (set.key === key ? { ...set, sync } : set))),
    [update],
  )

  useEffect(() => {
    let active = true
    setLoading(true)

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
            return {
              ...exercise,
              lastLoad: past.length > 0 ? past[past.length - 1].load : null,
              suggestedLoad: nextLoad(past, LOAD_INCREMENT_KG),
            }
          }),
        },
      )
      update(stored.map((set) => ({ ...set, key: newKey(), sync: 'synced' as const })))
    }

    load()
      .catch(() => {
        // Lecture impossible : on laisse l'écran dans son état de repos plutôt que de planter.
        if (active) setProgramDay(null)
      })
      .finally(() => {
        if (active) setLoading(false)
      })

    return () => {
      active = false
    }
  }, [day, weekday, update])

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

  return { loading, day: programDay, sets, logSet, retryFailed }
}
