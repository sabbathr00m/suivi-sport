import { act, renderHook, waitFor } from '@testing-library/react'
import { beforeEach, expect, test, vi } from 'vitest'

const api = vi.hoisted(() => ({
  fetchProgramDay: vi.fn(),
  fetchSetsOfDay: vi.fn(),
  fetchLoadHistory: vi.fn(),
  saveSet: vi.fn(),
  markSessionDone: vi.fn(),
}))

vi.mock('../../../src/features/session/sessionApi', () => api)

import { useSessionLog } from '../../../src/features/session/useSessionLog'

// Lundi 16 novembre 2026, 19h à Paris.
const monday = new Date('2026-11-16T18:00:00Z')
// Vendredi 20 novembre 2026, 19h à Paris.
const friday = new Date('2026-11-20T18:00:00Z')

const base = { unit: 'reps', tracksLoad: true, note: null, targetLoadKg: null }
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

beforeEach(() => {
  localStorage.clear()
  Object.values(api).forEach((fn) => fn.mockReset())
  api.fetchProgramDay.mockResolvedValue(programDay)
  api.fetchSetsOfDay.mockResolvedValue([])
  api.fetchLoadHistory.mockResolvedValue({})
  api.saveSet.mockResolvedValue(undefined)
  api.markSessionDone.mockResolvedValue(undefined)
})

async function ready(date = monday) {
  const view = renderHook(() => useSessionLog(date))
  await waitFor(() => expect(view.result.current.loading).toBe(false))
  return view
}

test('charge le jour de programme correspondant au jour de la semaine à Paris', async () => {
  const { result } = await ready()

  expect(api.fetchProgramDay).toHaveBeenCalledWith(1)
  expect(api.fetchSetsOfDay).toHaveBeenCalledWith('2026-11-16')
  expect(result.current.day?.name).toBe('Bas du corps A')
})

test('un jour sans programme donne day = null', async () => {
  api.fetchProgramDay.mockResolvedValue(null)

  const { result } = await ready(friday)

  expect(api.fetchProgramDay).toHaveBeenCalledWith(5)
  expect(result.current.day).toBeNull()
})

test('expose la dernière charge et la charge proposée à partir de l historique', async () => {
  api.fetchLoadHistory.mockResolvedValue({
    presse: [
      { load: 40, allRepsCompleted: true },
      { load: 40, allRepsCompleted: true },
      { load: 40, allRepsCompleted: true },
    ],
    curl: [{ load: 25, allRepsCompleted: false }],
  })

  const { result } = await ready()

  const [presse, curl] = result.current.day!.exercises
  expect(presse).toMatchObject({ lastLoad: 40, suggestedLoad: 42.5 })
  expect(curl).toMatchObject({ lastLoad: 25, suggestedLoad: null })
})

test('reprend les séries déjà enregistrées ce jour-là', async () => {
  api.fetchSetsOfDay.mockResolvedValue([
    { exerciseId: 'presse', setNumber: 1, loadKg: 40, reps: 10 },
  ])

  const { result } = await ready()

  expect(result.current.sets).toMatchObject([
    { exerciseId: 'presse', setNumber: 1, loadKg: 40, reps: 10, sync: 'synced' },
  ])
})

test('logSet ajoute la série à l état local avant la réponse réseau', async () => {
  let finish = () => {}
  api.saveSet.mockReturnValue(new Promise<void>((resolve) => (finish = resolve)))
  const { result } = await ready()

  let pending: Promise<void> = Promise.resolve()
  act(() => {
    pending = result.current.logSet({ exerciseId: 'presse', loadKg: 40, reps: 10 })
  })

  // Le réseau n'a pas encore répondu : la série est déjà là.
  expect(result.current.sets).toMatchObject([
    { exerciseId: 'presse', setNumber: 1, loadKg: 40, reps: 10, sync: 'pending' },
  ])
  expect(api.saveSet).toHaveBeenCalledWith({
    day: '2026-11-16',
    programDayId: 'd1',
    exerciseId: 'presse',
    setNumber: 1,
    loadKg: 40,
    reps: 10,
  })

  await act(async () => {
    finish()
    await pending
  })
  expect(result.current.sets[0].sync).toBe('synced')
})

test('une erreur réseau laisse la série visible et signale l échec', async () => {
  api.saveSet.mockRejectedValue(new Error('Failed to fetch'))
  const { result } = await ready()

  await act(async () => {
    await result.current.logSet({ exerciseId: 'presse', loadKg: 40, reps: 10 })
  })

  expect(result.current.sets).toMatchObject([
    { exerciseId: 'presse', setNumber: 1, loadKg: 40, reps: 10, sync: 'failed' },
  ])
})

test('numérote les séries par exercice', async () => {
  const { result } = await ready()

  await act(async () => {
    await result.current.logSet({ exerciseId: 'presse', loadKg: 40, reps: 10 })
  })
  await act(async () => {
    await result.current.logSet({ exerciseId: 'curl', loadKg: 25, reps: 12 })
  })
  await act(async () => {
    await result.current.logSet({ exerciseId: 'presse', loadKg: 40, reps: 9 })
  })

  expect(result.current.sets.map((set) => [set.exerciseId, set.setNumber])).toEqual([
    ['presse', 1],
    ['curl', 1],
    ['presse', 2],
  ])
})

test('retryFailed renvoie les séries en échec et les marque synchronisées', async () => {
  api.saveSet.mockRejectedValueOnce(new Error('Failed to fetch'))
  const { result } = await ready()
  await act(async () => {
    await result.current.logSet({ exerciseId: 'presse', loadKg: 40, reps: 10 })
  })

  await act(async () => {
    await result.current.retryFailed()
  })

  expect(api.saveSet).toHaveBeenCalledTimes(2)
  expect(result.current.sets[0].sync).toBe('synced')
})

test('logSet refuse une charge ou des répétitions non positives sans rien écrire', async () => {
  const { result } = await ready()

  await act(async () => {
    await expect(
      result.current.logSet({ exerciseId: 'presse', loadKg: 0, reps: 10 }),
    ).rejects.toThrow()
    await expect(
      result.current.logSet({ exerciseId: 'presse', loadKg: 40, reps: 0 }),
    ).rejects.toThrow()
  })

  expect(result.current.sets).toEqual([])
  expect(api.saveSet).not.toHaveBeenCalled()
})

test('une erreur de chargement est signalée et ne se confond pas avec un jour de repos', async () => {
  api.fetchProgramDay.mockRejectedValueOnce(new Error('Failed to fetch'))

  const { result } = await ready()

  expect(result.current.error).toBe(true)
  expect(result.current.day).toBeNull()

  act(() => result.current.reload())

  await waitFor(() => expect(result.current.day?.name).toBe('Bas du corps A'))
  expect(result.current.error).toBe(false)
})

test('un jour de repos n est pas une erreur', async () => {
  api.fetchProgramDay.mockResolvedValue(null)

  const { result } = await ready(friday)

  expect(result.current.error).toBe(false)
})

test('une série non synchronisée survit au démontage de l écran', async () => {
  api.saveSet.mockRejectedValueOnce(new Error('Failed to fetch'))
  const first = await ready()
  await act(async () => {
    await first.result.current.logSet({ exerciseId: 'presse', loadKg: 40, reps: 10 })
  })
  first.unmount()

  // Retour sur l'onglet : la base ne connaît pas cette série, l'écran doit la garder.
  const second = await ready()

  expect(second.result.current.sets).toMatchObject([
    { exerciseId: 'presse', setNumber: 1, loadKg: 40, reps: 10, sync: 'failed' },
  ])

  await act(async () => {
    await second.result.current.retryFailed()
  })
  second.unmount()
  api.fetchSetsOfDay.mockResolvedValue([{ exerciseId: 'presse', setNumber: 1, loadKg: 40, reps: 10 }])

  const third = await ready()

  // Une fois synchronisée, elle n'est plus gardée en double.
  expect(third.result.current.sets).toHaveLength(1)
  expect(third.result.current.sets[0].sync).toBe('synced')
})

test('après un retour sur l écran, la série suivante ne réutilise pas un numéro en attente', async () => {
  api.saveSet.mockRejectedValueOnce(new Error('Failed to fetch'))
  const first = await ready()
  await act(async () => {
    await first.result.current.logSet({ exerciseId: 'presse', loadKg: 40, reps: 10 })
  })
  first.unmount()
  const second = await ready()

  await act(async () => {
    await second.result.current.logSet({ exerciseId: 'presse', loadKg: 40, reps: 9 })
  })

  expect(second.result.current.sets.map((set) => set.setNumber)).toEqual([1, 2])
})

const setsOf = (exerciseId: string, count: number, loadKg: number, reps: number) =>
  Array.from({ length: count }, (_, i) => ({ exerciseId, setNumber: i + 1, loadKg, reps }))

test('une séance dont toutes les séries prévues sont enregistrées passe au statut terminée', async () => {
  // Au programme : presse 4 séries, leg curl 3 séries. Il ne manque que la dernière de leg curl.
  api.fetchSetsOfDay.mockResolvedValue([...setsOf('presse', 4, 40, 10), ...setsOf('curl', 2, 25, 12)])
  const { result } = await ready()

  await act(async () => {
    await result.current.logSet({ exerciseId: 'curl', loadKg: 25, reps: 12 })
  })

  expect(api.markSessionDone).toHaveBeenCalledTimes(1)
  expect(api.markSessionDone).toHaveBeenCalledWith({ day: '2026-11-16', programDayId: 'd1' })
})

test('tant qu un exercice n a pas toutes ses séries, la séance n est pas terminée', async () => {
  api.fetchSetsOfDay.mockResolvedValue(setsOf('presse', 4, 40, 10))
  const { result } = await ready()

  await act(async () => {
    await result.current.logSet({ exerciseId: 'curl', loadKg: 25, reps: 12 })
  })

  expect(api.markSessionDone).not.toHaveBeenCalled()
})

test('une dernière série non synchronisée ne termine pas la séance', async () => {
  api.fetchSetsOfDay.mockResolvedValue([...setsOf('presse', 4, 40, 10), ...setsOf('curl', 2, 25, 12)])
  api.saveSet.mockRejectedValue(new Error('Failed to fetch'))
  const { result } = await ready()

  await act(async () => {
    await result.current.logSet({ exerciseId: 'curl', loadKg: 25, reps: 12 })
  })

  expect(api.markSessionDone).not.toHaveBeenCalled()
})

// Une proposition « charge » acceptée fixe la charge de départ dans la nouvelle version.
const withTargetLoad = (targetLoadKg: number) => ({
  ...programDay,
  versionCreatedAt: '2026-11-14T10:00:00+00:00',
  exercises: programDay.exercises.map((exercise) => ({
    ...exercise,
    targetLoadKg: exercise.exerciseId === 'presse' ? targetLoadKg : null,
  })),
})

test('une charge fixée par une proposition acceptée est proposée à la séance suivante', async () => {
  api.fetchProgramDay.mockResolvedValue(withTargetLoad(36))
  api.fetchLoadHistory.mockResolvedValue({
    presse: [
      { day: '2026-11-09', load: 40, allRepsCompleted: false, performedAt: '2026-11-09T18:30:00+00:00' },
    ],
  })

  const { result } = await ready()

  expect(result.current.day!.exercises[0]).toMatchObject({ lastLoad: 40, suggestedLoad: 36 })
})

test('après une séance à la charge fixée, la règle de progression reprend la main', async () => {
  api.fetchProgramDay.mockResolvedValue(withTargetLoad(36))
  api.fetchLoadHistory.mockResolvedValue({
    presse: [
      { day: '2026-11-09', load: 40, allRepsCompleted: false, performedAt: '2026-11-09T18:30:00+00:00' },
      { day: '2026-11-14', load: 36, allRepsCompleted: true, performedAt: '2026-11-14T18:30:00+00:00' },
    ],
  })

  const { result } = await ready()

  expect(result.current.day!.exercises[0]).toMatchObject({ lastLoad: 36, suggestedLoad: 38.5 })
})

test('une charge acceptée le soir même d une séance vaut pour la séance suivante', async () => {
  // Séance du lundi à 19 h 30, proposition acceptée à 20 h 45 le même jour.
  api.fetchProgramDay.mockResolvedValue({
    ...withTargetLoad(36),
    versionCreatedAt: '2026-11-16T19:45:00+00:00',
  })
  api.fetchLoadHistory.mockResolvedValue({
    presse: [
      { day: '2026-11-16', load: 40, allRepsCompleted: false, performedAt: '2026-11-16T18:30:00+00:00' },
    ],
  })

  // Lundi suivant : la charge fixée doit être proposée, pas la règle de progression.
  const { result } = await ready(new Date('2026-11-23T18:00:00Z'))

  expect(result.current.day!.exercises[0]).toMatchObject({ lastLoad: 40, suggestedLoad: 36 })
})
