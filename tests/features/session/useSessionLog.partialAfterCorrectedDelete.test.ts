import { act, renderHook, waitFor } from '@testing-library/react'
import { beforeEach, expect, test, vi } from 'vitest'

// Relecture finale du 05/12 (journal-2, suite) : la suppression remise à plus tard d'une série qui
// rend incomplète une séance « terminée » la fait repasser « partielle », même quand cette série, en
// base, porte une correction qui a échoué hors réseau (« non synchronisée »). Une série en base compte
// pour savoir si la séance était complète, synchronisée ou non : sinon la suppression partait sans
// « partielle », et la base gardait « terminée » une séance à laquelle il manque une série.

type Slot = { day: string; programDayId: string; exerciseId: string; setNumber: number }
type Values = { loadKg: number | null; reps: number }

const api = vi.hoisted(() => ({
  fetchNextProgramDay: vi.fn(),
  fetchProgramDay: vi.fn(),
  fetchSetsOfDay: vi.fn(),
  fetchLoadHistory: vi.fn(),
  saveSet: vi.fn(),
  markSessionDone: vi.fn(),
  deleteSet: vi.fn(),
  markSessionPartial: vi.fn(),
}))

vi.mock('../../../src/features/session/sessionApi', () => api)

import { useSessionLog } from '../../../src/features/session/useSessionLog'

// L'iPhone verrouillé : la page est cachée.
let visibility: DocumentVisibilityState = 'visible'
Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => visibility })

// Lundi 16 novembre 2026, 19 h à Paris.
const monday = new Date('2026-11-16T18:00:00Z')
const MONDAY = '2026-11-16'
const DELETIONS = `suivi-sport:suppressions-en-attente:${MONDAY}`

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

/** La base simulée, par jour : les séries de la séance, et le statut de sa ligne `sessions`. */
const db = new Map<string, Values>()
const statuses = new Map<string, 'partial' | 'done'>()
/** Le réseau de la salle : coupé, toute requête échoue (« Load failed »). */
let online = true

const slotKey = (day: string, exerciseId: string, setNumber: number) => `${day}|${exerciseId}#${setNumber}`

function put(day: string, exerciseId: string, count: number, loadKg: number, reps: number) {
  for (let setNumber = 1; setNumber <= count; setNumber++) db.set(slotKey(day, exerciseId, setNumber), { loadKg, reps })
}

/** Nombre de séries d'un exercice en base, un jour donné. */
function count(day: string, exerciseId: string) {
  return [...db.keys()].filter((key) => key.startsWith(`${day}|${exerciseId}#`)).length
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

beforeEach(() => {
  visibility = 'visible'
  online = true
  localStorage.clear()
  db.clear()
  statuses.clear()
  Object.values(api).forEach((fn) => fn.mockReset())
  api.fetchNextProgramDay.mockResolvedValue(programDay)
  api.fetchProgramDay.mockResolvedValue(programDay)
  api.fetchSetsOfDay.mockImplementation(async (day: string) => rowsOf(day))
  api.fetchLoadHistory.mockResolvedValue({})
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

test('supprimée iPhone verrouillé après une correction ratée, la dernière série fait repasser « partielle » la séance terminée une fois la suppression faite', async () => {
  // Lundi soir : la séance est complète en base, « terminée ».
  put(MONDAY, 'presse', 4, 40, 10)
  put(MONDAY, 'curl', 3, 25, 12)
  statuses.set(MONDAY, 'done')
  const view = renderHook(() => useSessionLog(monday))
  await waitFor(() => expect(view.result.current.loading).toBe(false))
  const third = view.result.current.sets.find((set) => set.exerciseId === 'curl' && set.setNumber === 3)
  if (!third) throw new Error('leg curl 3 absente')

  // Dans la salle, sans réseau : pastille 3, 10 répétitions, « Enregistrer » ; la correction échoue.
  online = false
  await act(() => view.result.current.updateSet(third.key, { loadKg: 25, reps: 10 }))
  expect(view.result.current.sets.find((set) => set.key === third.key)).toMatchObject({ sync: 'failed', inDatabase: true })

  // Cette série n'a pas été faite : « Supprimer la série », et l'iPhone est verrouillé aussitôt.
  // La suppression échoue page cachée : elle attend sur l'appareil.
  visibility = 'hidden'
  await act(() => view.result.current.deleteLastSet('curl'))
  expect(localStorage.getItem(DELETIONS)).not.toBeNull()

  // À la maison, déverrouillé avec du réseau : la suppression en attente part.
  online = true
  await act(async () => {
    visibility = 'visible'
    document.dispatchEvent(new Event('visibilitychange'))
  })
  await waitFor(() => expect(localStorage.getItem(DELETIONS)).toBeNull())
  expect(count(MONDAY, 'curl')).toBe(2)

  // Il manque une série de leg curl : la séance n'est plus « terminée ».
  await waitFor(() => expect(statuses.get(MONDAY)).toBe('partial'))
})
