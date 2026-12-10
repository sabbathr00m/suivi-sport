import { act, renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

// Relecture du 05/12 : relancée le jour même, l'app peut renvoyer une suppression en attente pendant
// sa première lecture (le réseau revient : « online »). L'écran ne montre encore aucun jour : la
// séance se juge en base, ce qui prend plusieurs requêtes. Pendant ce temps, la lecture finit et
// renvoie la série refaite restée sur l'appareil : la séance est complète, markSessionDone part. La
// relecture de la base, faite avant l'écriture de cette série, répondait ensuite « incomplète » :
// markSessionPartial partait après markSessionDone, et la séance complète restait « partielle ». Si le
// jour s'est affiché entre-temps, c'est l'écran qui décide.
//
// Deux façons de le montrer : des lectures retenues à la main, puis un réseau simulé requête par
// requête, avec les vraies chaînes de requêtes de sessionApi et un temps d'aller-retour.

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

// L'iPhone verrouillé, ou une autre app ouverte un instant : la page est cachée.
let visibility: DocumentVisibilityState = 'visible'
Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => visibility })

// Lundi 16 novembre 2026, 19 h à Paris.
const monday = new Date('2026-11-16T18:00:00Z')
const MONDAY = '2026-11-16'
const DELETIONS = `suivi-sport:suppressions-en-attente:${MONDAY}`
const QUEUE = `suivi-sport:series-non-synchronisees:${MONDAY}`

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

/** La base simulée : les séries de la séance de lundi, et le statut de sa ligne `sessions`. */
const db = new Map<string, Values>()
const statuses = new Map<string, 'partial' | 'done'>()
/** Le réseau de la salle : coupé, toute requête échoue (« Load failed »). */
let online = true

const slotKey = (day: string, exerciseId: string, setNumber: number) => `${day}|${exerciseId}#${setNumber}`

function put(day: string, exerciseId: string, count: number, loadKg: number, reps: number) {
  for (let setNumber = 1; setNumber <= count; setNumber++) db.set(slotKey(day, exerciseId, setNumber), { loadKg, reps })
}

/** Numéros des séries d'un exercice en base, un jour donné. */
function numbers(day: string, exerciseId: string) {
  return [...db.keys()]
    .filter((key) => key.startsWith(`${day}|${exerciseId}#`))
    .map((key) => Number(key.split('#')[1]))
    .sort((a, b) => a - b)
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

function failIfOffline() {
  if (!online) throw new TypeError('Load failed')
}

/** Lectures du jour de programme retenues : chacune répond à l'appel de sa fonction, dans l'ordre. */
let heldProgramDays: (() => void)[] = []
let holdProgramDays = false

function readProgramDay() {
  if (!holdProgramDays) return Promise.resolve(programDay)
  return new Promise((resolve) => heldProgramDays.push(() => resolve(programDay)))
}

function reset() {
  visibility = 'visible'
  online = true
  localStorage.clear()
  db.clear()
  statuses.clear()
}

beforeEach(() => {
  reset()
  holdProgramDays = false
  heldProgramDays = []
  Object.values(api).forEach((fn) => fn.mockReset())
  // La séance du jour à la première lecture, ou relue par son identifiant pour juger le statut.
  api.fetchNextProgramDay.mockImplementation(readProgramDay)
  api.fetchProgramDayById.mockImplementation(readProgramDay)
  api.fetchProgramDay.mockResolvedValue(programDay)
  api.fetchSetsOfDay.mockImplementation(async (day: string) => {
    failIfOffline()
    return rowsOf(day)
  })
  api.fetchLoadHistory.mockResolvedValue({})
  // Comme sessionApi.saveSet : la première série crée la séance, « partielle ».
  api.saveSet.mockImplementation(async (input: Slot & Values) => {
    failIfOffline()
    db.set(slotKey(input.day, input.exerciseId, input.setNumber), { loadKg: input.loadKg, reps: input.reps })
    if (!statuses.has(input.day)) statuses.set(input.day, 'partial')
  })
  // Comme sessionApi.deleteSet : la série, puis la séance restée vide.
  api.deleteSet.mockImplementation(async (input: Slot) => {
    failIfOffline()
    db.delete(slotKey(input.day, input.exerciseId, input.setNumber))
    if (rowsOf(input.day).length === 0) statuses.delete(input.day)
  })
  api.markSessionDone.mockImplementation(async (input: { day: string }) => {
    failIfOffline()
    if (statuses.has(input.day)) statuses.set(input.day, 'done')
  })
  // Comme sessionApi.markSessionPartial : seule une séance « terminée » repasse à « partielle ».
  api.markSessionPartial.mockImplementation(async (input: { day: string }) => {
    failIfOffline()
    if (statuses.get(input.day) === 'done') statuses.set(input.day, 'partial')
  })
})

afterEach(() => {
  vi.useRealTimers()
})

/** Une suppression qui traîne sur le réseau du vestiaire, jusqu'à l'appel de `fail`. */
function slowDeletion() {
  let fail: () => void = () => {}
  api.deleteSet.mockImplementationOnce(
    () => new Promise<void>((_, reject) => (fail = () => reject(new TypeError('Load failed')))),
  )
  return { fail: () => fail() }
}

async function setVisibility(state: DocumentVisibilityState) {
  await act(async () => {
    visibility = state
    document.dispatchEvent(new Event('visibilitychange'))
  })
}

test('relancée le jour même, la suppression en attente renvoyée pendant la première lecture ne laisse pas « partielle » la séance refaite et complète', async () => {
  // Lundi soir, à la salle : la 3e série de leg curl termine la séance (« terminée »). Validée trop
  // tôt : « Supprimer la série », l'iPhone verrouillé aussitôt, la requête échoue sans réseau ; la
  // suppression attend sur l'appareil, avec « partielle ». Déverrouillé, toujours sans réseau, la
  // vraie 3e série est faite (no 4) et reste sur l'iPhone. Puis iOS tue l'app.
  put(MONDAY, 'presse', 4, 40, 10)
  put(MONDAY, 'curl', 2, 25, 12)
  statuses.set(MONDAY, 'partial')
  const before = renderHook(() => useSessionLog(monday))
  await waitFor(() => expect(before.result.current.loading).toBe(false))
  await act(() => before.result.current.logSet({ exerciseId: 'curl', loadKg: 25, reps: 12 }))
  await waitFor(() => expect(statuses.get(MONDAY)).toBe('done'))
  const wire = slowDeletion()
  let cancelling: Promise<void> = Promise.resolve()
  act(() => {
    cancelling = before.result.current.deleteLastSet('curl')
  })
  await setVisibility('hidden')
  online = false
  await act(async () => {
    wire.fail()
    await cancelling
  })
  await setVisibility('visible')
  await waitFor(() => expect(api.deleteSet).toHaveBeenCalledTimes(2))
  await act(() => before.result.current.logSet({ exerciseId: 'curl', loadKg: 25, reps: 12 }))
  before.unmount()

  // Relancée à la salle au moment où le réseau revient : la première lecture part, et l'événement
  // « online » arrive pendant qu'elle lit (son jour de programme demande plusieurs requêtes, elle
  // traîne). La suppression en attente part aussitôt ; la relecture de la base qui en décide traîne
  // aussi, mais lit les séries avant l'envoi de la série refaite, qui attend la fin de la lecture.
  online = true
  holdProgramDays = true
  const after = renderHook(() => useSessionLog(monday))
  await waitFor(() => expect(heldProgramDays).toHaveLength(1))
  await act(async () => {
    window.dispatchEvent(new Event('online'))
  })
  await waitFor(() => expect(localStorage.getItem(DELETIONS)).toBeNull())
  expect(numbers(MONDAY, 'curl')).toEqual([1, 2])
  const [firstLoad] = heldProgramDays.splice(0, 1)

  // La première lecture finit : la série refaite part, la séance est complète, markSessionDone part.
  await act(async () => {
    firstLoad()
  })
  await waitFor(() => expect(after.result.current.loading).toBe(false))
  await waitFor(() => expect(api.markSessionDone).toHaveBeenCalledTimes(2))
  expect(numbers(MONDAY, 'curl')).toEqual([1, 2, 4])

  // Puis la relecture de la base répond.
  holdProgramDays = false
  await act(async () => {
    for (const release of heldProgramDays.splice(0)) release()
    await new Promise((resolve) => setTimeout(resolve, 20))
  })

  // Lundi en base : presse 4 sur 4, leg curl 3 sur 3 (nos 1, 2 et 4) : la séance est complète.
  expect(numbers(MONDAY, 'presse')).toEqual([1, 2, 3, 4])
  expect(statuses.get(MONDAY)).toBe('done')
})

// Le réseau simulé requête par requête. Chaque fonction de sessionApi fait ses vraies requêtes,
// l'une après l'autre ; la base applique ou lit au milieu de chaque aller-retour :
//   - fetchNextProgramDay : jours et séances en parallèle, puis le jour choisi (2 allers-retours) ;
//   - fetchProgramDayById, fetchSetsOfDay, fetchLoadHistory : 1 aller-retour ;
//   - deleteSet : la séance, la série, ce qui reste (3 allers-retours, la séance n'étant pas vide) ;
//   - saveSet après une relance : la séance (cache vidé), puis la série (2 allers-retours) ;
//   - markSessionDone, markSessionPartial : 1 aller-retour.
// Les lectures du programme et de l'historique prennent `heavy` ms, les autres requêtes `small` ms.

let small = 20
let heavy = 20
/** Page suspendue par iOS : les réponses arrivées attendent son retour pour être traitées. */
let suspended = false
let held: (() => void)[] = []
/** Le cache des séances de sessionApi, vidé par la relance. */
const sessionCache = new Set<string>()
/** Ce que la base a fait, dans l'ordre. */
const serverLog: string[] = []

/** Un aller-retour de `ms` : la base agit au milieu, la réponse arrive à la fin. */
function trip<T>(ms: number, atServer: () => T): Promise<T> {
  const out = Math.floor(ms / 2)
  return new Promise<T>((resolve) => {
    setTimeout(() => {
      const value = atServer()
      setTimeout(() => {
        if (suspended) held.push(() => resolve(value))
        else resolve(value)
      }, ms - out)
    }, out)
  })
}

function realisticNetwork(latencies: { small: number; heavy: number }) {
  small = latencies.small
  heavy = latencies.heavy
  api.fetchNextProgramDay.mockImplementation(async () => {
    await Promise.all([trip(heavy, () => null), trip(heavy, () => null)])
    return trip(heavy, () => programDay)
  })
  api.fetchProgramDayById.mockImplementation(() => trip(heavy, () => programDay))
  api.fetchSetsOfDay.mockImplementation((day: string) =>
    trip(small, () => {
      const rows = rowsOf(day)
      serverLog.push(`lecture ${rows.map((row) => `${row.exerciseId}#${row.setNumber}`).join(',')}`)
      return rows
    }),
  )
  api.fetchLoadHistory.mockImplementation(() => trip(heavy, () => ({})))
  api.saveSet.mockImplementation(async (input: Slot & Values) => {
    if (!sessionCache.has(input.day)) {
      await trip(small, () => {
        if (!statuses.has(input.day)) statuses.set(input.day, 'partial')
      })
      sessionCache.add(input.day)
    }
    await trip(small, () => {
      db.set(slotKey(input.day, input.exerciseId, input.setNumber), { loadKg: input.loadKg, reps: input.reps })
      serverLog.push(`écriture ${input.exerciseId}#${input.setNumber}`)
    })
  })
  api.deleteSet.mockImplementation(async (input: Slot) => {
    const exists = await trip(small, () => statuses.has(input.day))
    if (!exists) return
    await trip(small, () => {
      db.delete(slotKey(input.day, input.exerciseId, input.setNumber))
      serverLog.push(`suppression ${input.exerciseId}#${input.setNumber}`)
    })
    const left = await trip(small, () => rowsOf(input.day).length)
    if (left > 0) return
    await trip(small, () => statuses.delete(input.day))
    sessionCache.delete(input.day)
  })
  api.markSessionDone.mockImplementation((input: { day: string }) =>
    trip(small, () => {
      if (statuses.has(input.day)) statuses.set(input.day, 'done')
      serverLog.push('terminée')
    }),
  )
  api.markSessionPartial.mockImplementation((input: { day: string }) =>
    trip(small, () => {
      if (statuses.get(input.day) === 'done') statuses.set(input.day, 'partial')
      serverLog.push('partielle')
    }),
  )
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
}

/**
 * L'iPhone relancé le soir même : la suppression de la 3e série de leg curl attend sur l'appareil,
 * avec « partielle », et la vraie 3e série (no 4) aussi. En base : presse 1 à 4, leg curl 1 à 3,
 * séance « terminée ». « online » arrive (ou une autre app s'ouvre) `delta` ms après le début de la
 * première lecture. Rend le statut final de la séance et ce que la base a fait.
 */
async function relaunch(delta: number, trigger: 'online' | 'autre app' = 'online') {
  reset()
  suspended = false
  held = []
  sessionCache.clear()
  serverLog.length = 0
  const deletion = { programDayId: 'd1', exerciseId: 'curl', setNumber: 3, partial: true }
  const redone = { exerciseId: 'curl', setNumber: 4, loadKg: 25, reps: 12, programDayId: 'd1' }
  localStorage.setItem(DELETIONS, JSON.stringify([deletion]))
  localStorage.setItem(QUEUE, JSON.stringify([redone]))
  put(MONDAY, 'presse', 4, 40, 10)
  put(MONDAY, 'curl', 3, 25, 12)
  statuses.set(MONDAY, 'done')

  const hook = renderHook(() => useSessionLog(monday))
  for (let elapsed = 0; elapsed < 12 * Math.max(small, heavy); elapsed++) {
    if (elapsed === delta && trigger === 'online') {
      await act(async () => {
        window.dispatchEvent(new Event('online'))
      })
    }
    if (elapsed === delta && trigger === 'autre app') {
      // La page passe en arrière-plan et iOS la suspend : les réponses en route arrivent, mais
      // attendent son retour, 3 s plus tard.
      await act(async () => {
        visibility = 'hidden'
        document.dispatchEvent(new Event('visibilitychange'))
        suspended = true
      })
      await act(async () => {
        await vi.advanceTimersByTimeAsync(3000)
      })
      await act(async () => {
        suspended = false
        visibility = 'visible'
        for (const release of held.splice(0)) release()
        document.dispatchEvent(new Event('visibilitychange'))
      })
    }
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1)
    })
  }
  hook.unmount()
  return { status: statuses.get(MONDAY), curl: numbers(MONDAY, 'curl'), log: serverLog.join(' > ') }
}

test('lectures du programme 1,25 à 3 fois plus lentes que les autres requêtes, « online » à tout moment de la première lecture : la séance refaite et complète finit « terminée »', async () => {
  // Relu par son identifiant (un aller-retour), le jour de programme se lit plus vite que le jour à
  // faire (deux). Au-delà de deux fois plus lente, la relecture, partie avant l'écriture de la série
  // refaite, ne répond encore qu'après que l'écran l'a renvoyée et a marqué la séance terminée :
  // c'est alors l'écran qui décide.
  const wrong: string[] = []
  for (const ratio of [1.25, 1.5, 2, 3]) {
    realisticNetwork({ small: 20, heavy: 20 * ratio })
    for (let delta = 0; delta <= 3 * heavy; delta += 2) {
      const { status, curl, log } = await relaunch(delta)
      expect(curl).toEqual([1, 2, 4])
      if (status !== 'done') wrong.push(`lectures ×${ratio}, online à ${delta} ms : ${status} (${log})`)
    }
  }
  expect(wrong).toEqual([])
})

test('une autre app ouverte 3 s pendant la première lecture (page suspendue), lectures du programme jusqu’à 2 fois plus lentes : la séance refaite et complète finit « terminée »', async () => {
  const wrong: string[] = []
  for (const ratio of [1, 1.5, 2]) {
    realisticNetwork({ small: 20, heavy: 20 * ratio })
    for (let delta = 0; delta <= 3 * heavy; delta += 5) {
      const { status, curl, log } = await relaunch(delta, 'autre app')
      expect(curl).toEqual([1, 2, 4])
      if (status !== 'done') wrong.push(`lectures ×${ratio}, autre app à ${delta} ms : ${status} (${log})`)
    }
  }
  expect(wrong).toEqual([])
})
