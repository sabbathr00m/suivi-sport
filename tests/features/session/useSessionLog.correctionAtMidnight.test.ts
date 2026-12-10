import { act, renderHook, waitFor } from '@testing-library/react'
import { beforeEach, expect, test, vi } from 'vitest'

// Revue finale du 05/12 (journal-1) : une correction validée pendant que l'écriture de sa série est
// encore en route se garde sur l'appareil dès « Enregistrer », sans attendre la réponse de cette
// écriture. Sinon, l'app reprise après minuit vide l'écran de la veille (le journal partagé passe au
// nouveau jour), et la correction, qui ne retrouve plus sa série quand l'écriture répond enfin, se
// perd sans rien garder ni envoyer ; de même quand iOS tue l'app pendant cette attente. La base
// simulée applique une requête quand elle la reçoit, pas quand sa réponse revient.

type Slot = { day: string; programDayId: string; exerciseId: string; setNumber: number }
type Values = { loadKg: number | null; reps: number }

const api = vi.hoisted(() => ({
  fetchNextProgramDay: vi.fn(),
  fetchProgramDay: vi.fn(),
  fetchProgramDayById: vi.fn(),
  fetchSetsOfDay: vi.fn(),
  fetchLoadHistory: vi.fn(),
  saveSet: vi.fn(),
  markSessionDone: vi.fn(),
  deleteSet: vi.fn(),
  markSessionPartial: vi.fn(),
}))

vi.mock('../../../src/features/session/sessionApi', () => api)

import { useSessionLog } from '../../../src/features/session/useSessionLog'

// Lundi 16 novembre 2026 à Paris : 19 h, puis 23 h 58 ; mardi 17, 7 h.
const mondayEvening = new Date('2026-11-16T18:00:00Z')
const mondayNight = new Date('2026-11-16T22:58:00Z')
const tuesdayMorning = new Date('2026-11-17T06:00:00Z')
const MONDAY = '2026-11-16'
const TUESDAY = '2026-11-17'
const MONDAY_QUEUE = `suivi-sport:series-non-synchronisees:${MONDAY}`

const base = { unit: 'reps', tracksLoad: true, equipment: 'Machine', note: null, targetLoadKg: null }
const programDay = {
  id: 'd1',
  name: 'Bas du corps A',
  weekday: 1,
  versionCreatedAt: '2026-11-01T10:00:00+00:00',
  exercises: [
    { ...base, exerciseId: 'presse', name: 'Presse à cuisses', position: 1, targetSets: 4, targetReps: 10 },
    { ...base, exerciseId: 'curl', name: 'Leg curl allongé', position: 2, targetSets: 3, targetReps: 12 },
  ],
}

/** La base simulée, par jour : une série par exercice et par numéro. */
const db = new Map<string, Values>()
const slotKey = (day: string, exerciseId: string, setNumber: number) => `${day}|${exerciseId}#${setNumber}`

function stored(day: string, exerciseId: string, setNumber: number): Values | undefined {
  return db.get(slotKey(day, exerciseId, setNumber))
}

/** Les séries d'un jour en base, comme les lit fetchSetsOfDay. */
function rowsOf(day: string) {
  return [...db.entries()]
    .filter(([key]) => key.startsWith(`${day}|`))
    .map(([key, values]) => {
      const [exerciseId, setNumber] = key.slice(day.length + 1).split('#')
      return { exerciseId, setNumber: Number(setNumber), ...values }
    })
}

function writeToDb(input: Slot & Values) {
  db.set(slotKey(input.day, input.exerciseId, input.setNumber), { loadKg: input.loadKg, reps: input.reps })
}

/** Une réponse du réseau qui tarde, jusqu'à l'appel de `open`. */
function gate() {
  let open: () => void = () => {}
  const promise = new Promise<void>((resolve) => (open = resolve))
  return { promise, open: () => open() }
}

beforeEach(() => {
  localStorage.clear()
  db.clear()
  Object.values(api).forEach((fn) => fn.mockReset())
  api.fetchNextProgramDay.mockResolvedValue(programDay)
  api.fetchProgramDay.mockResolvedValue(programDay)
  api.fetchProgramDayById.mockResolvedValue(programDay)
  api.fetchSetsOfDay.mockImplementation(async (day: string) => rowsOf(day))
  api.fetchLoadHistory.mockResolvedValue({})
  api.saveSet.mockImplementation(async (input: Slot & Values) => writeToDb(input))
  api.deleteSet.mockImplementation(async (input: Slot) => db.delete(slotKey(input.day, input.exerciseId, input.setNumber)))
  api.markSessionDone.mockResolvedValue(undefined)
  api.markSessionPartial.mockResolvedValue(undefined)
})

/**
 * Lundi à 23 h 58, sur le réseau lent de la salle : la série 1 (40 kg × 10) est validée, puis
 * aussitôt corrigée (pastille 1, 8 répétitions, « Enregistrer ») avant que son écriture ait répondu ;
 * l'iPhone se verrouille. La requête de la nuit est appliquée par la base dès son arrivée, seule sa
 * réponse attendant la reprise (`landed`), ou s'est perdue en route, iOS rapportant son échec à la
 * reprise (`lost`). Mardi à 7 h, la coquille passe à mardi, dont la lecture prend un moment ; la
 * requête de la nuit répond pendant cette lecture (`during`), ou après (`after`). Puis le réseau est là.
 */
async function correctionPendingAtMidnight(write: 'landed' | 'lost', answer: 'during' | 'after') {
  const night = gate()
  api.saveSet.mockImplementationOnce(async (input: Slot & Values) => {
    if (write === 'landed') writeToDb(input)
    await night.promise
    if (write === 'lost') throw new TypeError('Load failed')
  })
  const view = renderHook(({ date }) => useSessionLog(date), { initialProps: { date: mondayNight } })
  await waitFor(() => expect(view.result.current.loading).toBe(false))

  act(() => {
    void view.result.current.logSet({ exerciseId: 'presse', loadKg: 40, reps: 10 })
  })
  let correcting: Promise<void> = Promise.resolve()
  act(() => {
    correcting = view.result.current.updateSet(view.result.current.sets[0].key, { loadKg: 40, reps: 8 })
  })

  const tuesdayRead = gate()
  api.fetchNextProgramDay.mockImplementation(async (day: string) => {
    if (day === TUESDAY) await tuesdayRead.promise
    return programDay
  })
  view.rerender({ date: tuesdayMorning })
  await waitFor(() => expect(api.fetchNextProgramDay).toHaveBeenLastCalledWith(TUESDAY))

  if (answer === 'during') {
    await act(async () => {
      night.open()
      await correcting
    })
    await act(async () => tuesdayRead.open())
    await waitFor(() => expect(view.result.current.loading).toBe(false))
  } else {
    await act(async () => tuesdayRead.open())
    await waitFor(() => expect(view.result.current.loading).toBe(false))
    await act(async () => {
      night.open()
      await correcting
    })
  }
  // Le réseau est là : ce qui reste de lundi part vers lundi.
  await act(async () => {
    window.dispatchEvent(new Event('online'))
  })
  await waitFor(() => expect(localStorage.getItem(MONDAY_QUEUE)).toBeNull())
}

test('minuit : écrite en base à 23 h 58, la série garde sa correction quand la réponse revient pendant la lecture de mardi', async () => {
  await correctionPendingAtMidnight('landed', 'during')

  expect(stored(MONDAY, 'presse', 1)).toEqual({ loadKg: 40, reps: 8 })
  expect(rowsOf(TUESDAY)).toEqual([])
})

test('minuit : écrite en base à 23 h 58, la série garde sa correction quand la réponse revient après la lecture de mardi', async () => {
  await correctionPendingAtMidnight('landed', 'after')

  expect(stored(MONDAY, 'presse', 1)).toEqual({ loadKg: 40, reps: 8 })
  expect(rowsOf(TUESDAY)).toEqual([])
})

test('minuit : la correction n’est pas perdue quand la requête de la nuit, jamais arrivée, échoue pendant la lecture de mardi', async () => {
  await correctionPendingAtMidnight('lost', 'during')

  expect(stored(MONDAY, 'presse', 1)).toEqual({ loadKg: 40, reps: 8 })
  expect(rowsOf(TUESDAY)).toEqual([])
})

test('minuit : la correction n’est pas perdue quand la requête de la nuit, jamais arrivée, échoue après la lecture de mardi', async () => {
  await correctionPendingAtMidnight('lost', 'after')

  expect(stored(MONDAY, 'presse', 1)).toEqual({ loadKg: 40, reps: 8 })
  expect(rowsOf(TUESDAY)).toEqual([])
})

/**
 * Lundi soir, réseau faible : la série 1 (40 kg × 10) est validée, son écriture part et ne répondra
 * jamais ; elle est corrigée (8 répétitions) pendant ce temps. L'iPhone se verrouille, puis iOS tue
 * l'app. L'écriture est arrivée en base (`landed`), ou pas (`lost`).
 */
async function correctionPendingWhenAppKilled(write: 'landed' | 'lost') {
  api.saveSet.mockImplementationOnce((input: Slot & Values) => {
    if (write === 'landed') writeToDb(input)
    return new Promise<void>(() => {})
  })
  const first = renderHook(() => useSessionLog(mondayEvening))
  await waitFor(() => expect(first.result.current.loading).toBe(false))
  act(() => {
    void first.result.current.logSet({ exerciseId: 'presse', loadKg: 40, reps: 10 })
  })
  act(() => {
    void first.result.current.updateSet(first.result.current.sets[0].key, { loadKg: 40, reps: 8 })
  })
  first.unmount()

  // Relancée plus tard, avec du réseau : ce qui attend sur l'appareil repart.
  const second = renderHook(() => useSessionLog(mondayEvening))
  await waitFor(() => expect(second.result.current.loading).toBe(false))
  await waitFor(() => expect(second.result.current.sets).toMatchObject([{ setNumber: 1, sync: 'synced' }]))
  return second
}

test('iOS tue l’app pendant que la correction attend l’écriture de sa série, arrivée en base : relancée, l’app retrouve la correction et l’envoie', async () => {
  const { result } = await correctionPendingWhenAppKilled('landed')

  expect(result.current.sets).toMatchObject([{ setNumber: 1, loadKg: 40, reps: 8, sync: 'synced' }])
  expect(stored(MONDAY, 'presse', 1)).toEqual({ loadKg: 40, reps: 8 })
})

test('iOS tue l’app pendant que la correction attend l’écriture de sa série, perdue en route : relancée, l’app retrouve la correction et l’envoie', async () => {
  const { result } = await correctionPendingWhenAppKilled('lost')

  expect(result.current.sets).toMatchObject([{ setNumber: 1, loadKg: 40, reps: 8, sync: 'synced' }])
  expect(stored(MONDAY, 'presse', 1)).toEqual({ loadKg: 40, reps: 8 })
})
