import { useCallback, useEffect, useState } from 'react'
import type { SessionRecord } from '../../lib/domain/signals'
import { fetchProgramDays, fetchSessions, type ProgramDaySummary } from './sessionApi'

export type ProgramState = {
  loading: boolean
  error: boolean
  days: ProgramDaySummary[]
  sessions: SessionRecord[]
  /** Relit sans effacer ce qui est affiché. */
  reload(): void
}

/** Le programme actif et toutes les séances : de quoi suivre la montée en charge et la semaine. */
export function useProgram(): ProgramState {
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(false)
  const [days, setDays] = useState<ProgramDaySummary[]>([])
  const [sessions, setSessions] = useState<SessionRecord[]>([])
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let active = true
    setLoading(true)
    Promise.all([fetchProgramDays(), fetchSessions()]).then(
      ([nextDays, nextSessions]) => {
        if (!active) return
        setDays(nextDays)
        setSessions(nextSessions)
        setError(false)
        setLoading(false)
      },
      () => {
        if (!active) return
        setError(true)
        setLoading(false)
      },
    )
    return () => {
      active = false
    }
  }, [attempt])

  const reload = useCallback(() => setAttempt((count) => count + 1), [])

  return { loading, error, days, sessions, reload }
}
