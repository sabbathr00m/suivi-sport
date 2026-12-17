import { act, renderHook, waitFor } from '@testing-library/react'
import { beforeEach, expect, test, vi } from 'vitest'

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

// Lundi 16 novembre 2026, 19h à Paris.
const monday = new Date('2026-11-16T18:00:00Z')
// Vendredi 20 novembre 2026, 19h à Paris.
const friday = new Date('2026-11-20T18:00:00Z')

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

beforeEach(() => {
  localStorage.clear()
  Object.values(api).forEach((fn) => fn.mockReset())
  api.fetchNextProgramDay.mockResolvedValue(programDay)
  // Repli des anciennes séries en attente, sans séance de programme : le jour de la semaine.
  api.fetchProgramDay.mockResolvedValue(programDay)
  api.fetchProgramDayById.mockResolvedValue(programDay)
  api.fetchSetsOfDay.mockResolvedValue([])
  api.fetchLoadHistory.mockResolvedValue({})
  api.saveSet.mockResolvedValue(undefined)
  api.markSessionDone.mockResolvedValue(undefined)
  api.deleteSet.mockResolvedValue(undefined)
  api.markSessionPartial.mockResolvedValue(undefined)
})

async function ready(date = monday) {
  const view = renderHook(() => useSessionLog(date))
  await waitFor(() => expect(view.result.current.loading).toBe(false))
  return view
}

test('charge la séance du jour à Paris : la suivante du programme, quel que soit le jour', async () => {
  const { result } = await ready()

  expect(api.fetchNextProgramDay).toHaveBeenCalledWith('2026-11-16')
  // Plus aucune séance n'est cherchée par le jour de la semaine.
  expect(api.fetchProgramDay).not.toHaveBeenCalled()
  expect(api.fetchSetsOfDay).toHaveBeenCalledWith('2026-11-16')
  expect(result.current.day?.name).toBe('Bas du corps A')
})

test('un vendredi ouvre la séance suivante, même sans séance attachée au vendredi', async () => {
  api.fetchNextProgramDay.mockResolvedValue({ ...programDay, id: 'd2', name: 'Haut du corps A', weekday: 2 })

  const { result } = await ready(friday)

  expect(api.fetchNextProgramDay).toHaveBeenCalledWith('2026-11-20')
  expect(result.current.day?.name).toBe('Haut du corps A')
})

test('sans programme, day = null', async () => {
  api.fetchNextProgramDay.mockResolvedValue(null)

  const { result } = await ready(friday)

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

test('aux haltères de la salle, la charge proposée suit le pas des haltères (2,5 kg par défaut)', async () => {
  api.fetchNextProgramDay.mockResolvedValue({
    ...programDay,
    exercises: [
      {
        ...base,
        equipment: 'Haltères',
        exerciseId: 'fentes',
        name: 'Fentes marchées haltères',
        position: 1,
        targetSets: 3,
        targetReps: 10,
      },
    ],
  })
  api.fetchLoadHistory.mockResolvedValue({ fentes: [{ load: 12, allRepsCompleted: true }] })

  const { result } = await ready()

  expect(result.current.day!.exercises[0]).toMatchObject({ lastLoad: 12, suggestedLoad: 14.5 })
})

const DUMBBELL = [2, 4, 6, 8, 10, 12, 14, 16, 18, 20]
const goblet = {
  ...base,
  equipment: 'Haltère',
  exerciseId: 'goblet',
  name: 'Goblet squat',
  position: 1,
  targetSets: 4,
  targetRepsMin: 8,
  targetReps: 12,
}
const plank = {
  ...base,
  unit: 'seconds',
  tracksLoad: false,
  equipment: 'Poids du corps',
  exerciseId: 'planche',
  name: 'Gainage planche',
  position: 2,
  targetSets: 3,
  targetRepsMin: 30,
  targetReps: 45,
}

function homeDay(exercises: object[]) {
  api.fetchNextProgramDay.mockResolvedValue({ ...programDay, exercises, dumbbellLoads: DUMBBELL })
}

test('avec un seul haltère, la charge proposée est la charge possible suivante', async () => {
  homeDay([goblet])
  api.fetchLoadHistory.mockResolvedValue({ goblet: [{ load: 12, allRepsCompleted: true }] })

  const { result } = await ready()

  expect(result.current.day!.dumbbellLoads).toEqual(DUMBBELL)
  expect(result.current.day!.exercises[0]).toMatchObject({ lastLoad: 12, suggestedLoad: 14, progressionCue: null })
})

test('à la charge la plus lourde de l’haltère, plus de charge proposée : la consigne le dit', async () => {
  homeDay([goblet])
  api.fetchLoadHistory.mockResolvedValue({ goblet: [{ load: 20, allRepsCompleted: true }] })

  const { result } = await ready()

  expect(result.current.day!.exercises[0]).toMatchObject({ lastLoad: 20, suggestedLoad: null, progressionCue: 'dumbbell-max' })
})

test('à la charge la plus lourde mais une série manquée : ni charge ni consigne', async () => {
  homeDay([goblet])
  api.fetchLoadHistory.mockResolvedValue({ goblet: [{ load: 20, allRepsCompleted: false }] })

  const { result } = await ready()

  expect(result.current.day!.exercises[0]).toMatchObject({ suggestedLoad: null, progressionCue: null })
})

test('au maximum validé, une hausse de volume du bilan garde la consigne de tempo', async () => {
  // Le bilan a relevé la cible : la séance validée au maximum ne l’est plus face à la nouvelle,
  // mais elle l’était face à la sienne. La descente lente continue.
  homeDay([goblet])
  api.fetchLoadHistory.mockResolvedValue({
    goblet: [
      { load: 20, allRepsCompleted: false, validatedThen: true },
      { load: 20, allRepsCompleted: false, validatedThen: false },
    ],
  })

  const { result } = await ready()

  expect(result.current.day!.exercises[0]).toMatchObject({ suggestedLoad: null, progressionCue: 'dumbbell-max' })
})

test('une charge fixée par une proposition acceptée l’emporte sur l’haltère', async () => {
  homeDay([{ ...goblet, targetLoadKg: 10 }])
  api.fetchLoadHistory.mockResolvedValue({
    goblet: [{ load: 20, allRepsCompleted: true, versionCreatedAt: '2026-10-01T10:00:00+00:00' }],
  })

  const { result } = await ready()

  expect(result.current.day!.exercises[0]).toMatchObject({ suggestedLoad: 10, progressionCue: null })
})

test('au poids du corps, le haut de la fourchette atteint partout appelle la variante plus dure', async () => {
  homeDay([goblet, plank])
  api.fetchLoadHistory.mockResolvedValue({ planche: [{ load: 0, allRepsCompleted: true, totalReps: 140 }] })

  const { result } = await ready()

  expect(result.current.day!.exercises[1]).toMatchObject({ lastLoad: null, suggestedLoad: null, progressionCue: 'bodyweight-top' })
})

test('au poids du corps, une série sous le haut de la fourchette : pas de consigne', async () => {
  homeDay([plank])
  api.fetchLoadHistory.mockResolvedValue({ planche: [{ load: 0, allRepsCompleted: false, totalReps: 130 }] })

  const { result } = await ready()

  expect(result.current.day!.exercises[0]).toMatchObject({ lastLoad: null, suggestedLoad: null, progressionCue: null })
})

test('au poids du corps sans fourchette (cible fixe de la version 1) : pas de consigne', async () => {
  homeDay([{ ...plank, targetRepsMin: 40, targetReps: 40 }])
  api.fetchLoadHistory.mockResolvedValue({ planche: [{ load: 0, allRepsCompleted: true, totalReps: 122 }] })

  const { result } = await ready()

  expect(result.current.day!.exercises[0]).toMatchObject({ progressionCue: null })
})

test('au poids du corps sans minimum connu : pas de consigne', async () => {
  homeDay([{ ...plank, targetRepsMin: undefined, targetReps: 40 }])
  api.fetchLoadHistory.mockResolvedValue({ planche: [{ load: 0, allRepsCompleted: true, totalReps: 122 }] })

  const { result } = await ready()

  expect(result.current.day!.exercises[0]).toMatchObject({ progressionCue: null })
})

test('une séance notée sans charge ne compte pas pour un exercice chargé', async () => {
  homeDay([goblet])
  api.fetchLoadHistory.mockResolvedValue({
    goblet: [
      { load: 12, allRepsCompleted: true },
      { load: 0, allRepsCompleted: true },
    ],
  })

  const { result } = await ready()

  expect(result.current.day!.exercises[0]).toMatchObject({ lastLoad: 12, suggestedLoad: 14 })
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
  api.fetchNextProgramDay.mockRejectedValueOnce(new Error('Failed to fetch'))

  const { result } = await ready()

  expect(result.current.error).toBe(true)
  expect(result.current.day).toBeNull()

  act(() => result.current.reload())

  await waitFor(() => expect(result.current.day?.name).toBe('Bas du corps A'))
  expect(result.current.error).toBe(false)
})

test('un jour de repos n est pas une erreur', async () => {
  api.fetchNextProgramDay.mockResolvedValue(null)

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

  // Retour sur l'onglet : la base ne connaît pas cette série, l'écran la garde, et elle repart
  // toute seule (renvoi au chargement, revue finale).
  const second = await ready()

  expect(second.result.current.sets).toMatchObject([{ exerciseId: 'presse', setNumber: 1, loadKg: 40, reps: 10 }])
  await waitFor(() => expect(second.result.current.sets[0].sync).toBe('synced'))
  expect(api.saveSet).toHaveBeenCalledTimes(2)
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
  api.fetchNextProgramDay.mockResolvedValue(withTargetLoad(36))
  api.fetchLoadHistory.mockResolvedValue({
    presse: [
      { day: '2026-11-09', load: 40, allRepsCompleted: false, performedAt: '2026-11-09T18:30:00+00:00' },
    ],
  })

  const { result } = await ready()

  expect(result.current.day!.exercises[0]).toMatchObject({ lastLoad: 40, suggestedLoad: 36 })
})

test('après une séance à la charge fixée, la règle de progression reprend la main', async () => {
  api.fetchNextProgramDay.mockResolvedValue(withTargetLoad(36))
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
  api.fetchNextProgramDay.mockResolvedValue({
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

// — Corriger, annuler, terminer (tâche 14) —

const QUEUE = 'suivi-sport:series-non-synchronisees:2026-11-16'
const DELETIONS = 'suivi-sport:suppressions-en-attente:2026-11-16'

test('modifier une série la réécrit sous le même numéro', async () => {
  api.fetchSetsOfDay.mockResolvedValue(setsOf('presse', 2, 40, 10))
  const { result } = await ready()

  await act(() => result.current.updateSet(result.current.sets[1].key, { loadKg: 45, reps: 8 }))

  expect(api.saveSet).toHaveBeenLastCalledWith(
    expect.objectContaining({ exerciseId: 'presse', setNumber: 2, loadKg: 45, reps: 8 }),
  )
  expect(result.current.sets[1]).toMatchObject({ setNumber: 2, loadKg: 45, reps: 8, sync: 'synced' })
})

test('une correction refuse une charge ou des répétitions non positives', async () => {
  api.fetchSetsOfDay.mockResolvedValue(setsOf('presse', 1, 40, 10))
  const { result } = await ready()

  await act(async () => {
    await expect(result.current.updateSet(result.current.sets[0].key, { loadKg: 0, reps: 10 })).rejects.toThrow()
  })

  expect(api.saveSet).not.toHaveBeenCalled()
})

test('une correction non synchronisée survit à un rechargement', async () => {
  api.fetchSetsOfDay.mockResolvedValue(setsOf('presse', 2, 40, 10))
  api.saveSet.mockRejectedValueOnce(new Error('Failed to fetch'))
  const first = await ready()
  await act(() => first.result.current.updateSet(first.result.current.sets[1].key, { loadKg: 45, reps: 8 }))
  first.unmount()

  // La base garde l'ancienne série 2 : la correction faite sur l'iPhone reste, et repart toute seule.
  const second = await ready()

  expect(second.result.current.sets).toHaveLength(2)
  expect(second.result.current.sets[1]).toMatchObject({ setNumber: 2, loadKg: 45, reps: 8 })
  // Un second envoi, sans geste : l'échec du premier, puis le renvoi au chargement.
  await waitFor(() => expect(api.saveSet).toHaveBeenCalledTimes(2))
  expect(api.saveSet).toHaveBeenLastCalledWith(expect.objectContaining({ setNumber: 2, loadKg: 45, reps: 8 }))
})

test('supprimer la dernière série libère son numéro', async () => {
  api.fetchSetsOfDay.mockResolvedValue(setsOf('presse', 2, 40, 10))
  const { result } = await ready()

  await act(() => result.current.deleteLastSet('presse'))

  expect(api.deleteSet).toHaveBeenCalledWith({ day: '2026-11-16', programDayId: 'd1', exerciseId: 'presse', setNumber: 2 })
  expect(result.current.sets).toHaveLength(1)

  await act(() => result.current.logSet({ exerciseId: 'presse', loadKg: 40, reps: 10 }))
  expect(api.saveSet).toHaveBeenLastCalledWith(expect.objectContaining({ setNumber: 2 }))
})

test('une série non synchronisée se supprime de l’iPhone tout de suite, même hors réseau', async () => {
  api.saveSet.mockRejectedValueOnce(new Error('Failed to fetch'))
  api.deleteSet.mockRejectedValueOnce(new Error('Failed to fetch'))
  const { result } = await ready()
  await act(() => result.current.logSet({ exerciseId: 'presse', loadKg: 40, reps: 10 }))
  expect(localStorage.getItem(QUEUE)).not.toBeNull()

  await act(() => result.current.deleteLastSet('presse'))

  expect(result.current.sets).toHaveLength(0)
  expect(result.current.deleteError).toBeNull()
  expect(localStorage.getItem(QUEUE)).toBeNull()
  // Elle a pu arriver en base sans réponse, avec sa séance : sa suppression attend le réseau.
  expect(localStorage.getItem(DELETIONS)).not.toBeNull()

  await act(async () => {
    window.dispatchEvent(new Event('online'))
  })

  await waitFor(() => expect(localStorage.getItem(DELETIONS)).toBeNull())
  expect(api.deleteSet).toHaveBeenLastCalledWith({ day: '2026-11-16', programDayId: 'd1', exerciseId: 'presse', setNumber: 1 })
})

test('annuler une série encore en vol la supprime une fois écrite', async () => {
  let resolveSave = () => {}
  api.saveSet.mockReturnValueOnce(new Promise<void>((resolve) => (resolveSave = resolve)))
  const { result } = await ready()
  act(() => {
    void result.current.logSet({ exerciseId: 'presse', loadKg: 40, reps: 10 })
  })

  let deleting: Promise<void> = Promise.resolve()
  act(() => {
    deleting = result.current.deleteLastSet('presse')
  })
  // Rien ne part en base tant que l'écriture n'a pas répondu.
  expect(api.deleteSet).not.toHaveBeenCalled()
  await act(async () => {
    resolveSave()
    await deleting
  })

  expect(api.deleteSet).toHaveBeenCalledTimes(1)
  expect(result.current.sets).toHaveLength(0)
})

test('annuler une série en vol dont l’écriture échoue la retire, et nettoie la base au passage', async () => {
  let failSave = () => {}
  api.saveSet.mockReturnValueOnce(new Promise<void>((_, reject) => (failSave = () => reject(new Error('Failed to fetch')))))
  const { result } = await ready()
  act(() => {
    void result.current.logSet({ exerciseId: 'presse', loadKg: 40, reps: 10 })
  })

  let deleting: Promise<void> = Promise.resolve()
  act(() => {
    deleting = result.current.deleteLastSet('presse')
  })
  await act(async () => {
    failSave()
    await deleting
  })

  // L'écriture a pu arriver en base sans réponse (ou créer la séance) : la suppression y passe aussi.
  expect(api.deleteSet).toHaveBeenCalledWith({ day: '2026-11-16', programDayId: 'd1', exerciseId: 'presse', setNumber: 1 })
  expect(result.current.sets).toHaveLength(0)
  expect(localStorage.getItem(QUEUE)).toBeNull()
  expect(localStorage.getItem(DELETIONS)).toBeNull()
})

test('une série validée pendant une suppression s’affiche tout de suite, sans reprendre le numéro supprimé', async () => {
  api.fetchSetsOfDay.mockResolvedValue(setsOf('presse', 2, 40, 10))
  let finishDelete = () => {}
  api.deleteSet.mockReturnValueOnce(new Promise<void>((resolve) => (finishDelete = resolve)))
  const { result } = await ready()

  let deleting: Promise<void> = Promise.resolve()
  let logging: Promise<void> = Promise.resolve()
  act(() => {
    deleting = result.current.deleteLastSet('presse')
  })
  // La série 2 quitte l'écran sans attendre la base.
  expect(result.current.sets.map((set) => set.setNumber)).toEqual([1])
  act(() => {
    logging = result.current.logSet({ exerciseId: 'presse', loadKg: 42.5, reps: 10 })
  })
  expect(result.current.sets.map((set) => set.setNumber)).toEqual([1, 3])
  await act(async () => {
    finishDelete()
    await deleting
    await logging
  })

  // Le numéro 2 reste pris tant que sa suppression n'a pas répondu : si elle n'a pas abouti, la
  // nouvelle série n'écrase pas l'ancienne, et si elle aboutit après, elle ne l'emporte pas.
  expect(api.saveSet).toHaveBeenLastCalledWith(expect.objectContaining({ setNumber: 3, loadKg: 42.5 }))
  expect(result.current.sets.map((set) => set.setNumber)).toEqual([1, 3])
})

test('un échec de suppression garde la série et le dit', async () => {
  api.fetchSetsOfDay.mockResolvedValue(setsOf('presse', 2, 40, 10))
  api.deleteSet.mockRejectedValue(new Error('réseau'))
  const { result } = await ready()

  await act(() => result.current.deleteLastSet('presse'))

  expect(result.current.sets).toHaveLength(2)
  expect(result.current.deleteError).toBe('La série n’a pas été supprimée. Vérifiez le réseau, puis réessayez.')
})

test('une séance terminée redevient partielle après une suppression', async () => {
  api.fetchSetsOfDay.mockResolvedValue([...setsOf('presse', 4, 40, 10), ...setsOf('curl', 3, 25, 12)])
  const { result } = await ready()

  await act(() => result.current.deleteLastSet('curl'))

  expect(api.markSessionPartial).toHaveBeenCalledWith({ day: '2026-11-16', programDayId: 'd1' })
})

test('une suppression dans une séance déjà incomplète ne change pas son statut', async () => {
  api.fetchSetsOfDay.mockResolvedValue(setsOf('presse', 2, 40, 10))
  const { result } = await ready()

  await act(() => result.current.deleteLastSet('presse'))

  expect(api.markSessionPartial).not.toHaveBeenCalled()
})

test('l’arrêt de la séance vaut pour la journée', async () => {
  const { result } = await ready()
  expect(result.current.ended).toBe(false)

  act(() => result.current.endSession())

  expect(result.current.ended).toBe(true)
  expect((await ready()).result.current.ended).toBe(true)
  expect((await ready(friday)).result.current.ended).toBe(false)
})

test('reprendre une séance arrêtée la rouvre', async () => {
  const { result } = await ready()
  act(() => result.current.endSession())

  await act(() => result.current.logSet({ exerciseId: 'presse', loadKg: 40, reps: 10 }))

  expect(result.current.ended).toBe(false)
  expect(localStorage.getItem('suivi-sport:seance-arretee:2026-11-16')).toBeNull()
})

test('l’heure de la dernière série vient de la base, puis de la série validée', async () => {
  api.fetchSetsOfDay.mockResolvedValue([
    { exerciseId: 'presse', setNumber: 1, loadKg: 40, reps: 10, performedAt: '2026-11-16T17:40:00+00:00' },
    { exerciseId: 'presse', setNumber: 2, loadKg: 40, reps: 10, performedAt: '2026-11-16T17:45:00+00:00' },
  ])
  const { result } = await ready()
  expect(result.current.lastSetAt).toBe('2026-11-16T17:45:00+00:00')

  const before = Date.now()
  await act(() => result.current.logSet({ exerciseId: 'presse', loadKg: 40, reps: 10 }))

  expect(Date.parse(result.current.lastSetAt!)).toBeGreaterThanOrEqual(before)
})

// — Revue finale : file des séries (renvoi, autres jours, minuit, suppression d'une série en base) —

// Mardi 17 novembre 2026, 19 h à Paris.
const tuesday = new Date('2026-11-17T18:00:00Z')
const queueOf = (day: string) => `suivi-sport:series-non-synchronisees:${day}`

test('au chargement, une série restée sur l’appareil repart toute seule', async () => {
  localStorage.setItem(QUEUE, JSON.stringify([{ exerciseId: 'presse', setNumber: 1, loadKg: 40, reps: 10 }]))

  const { result } = await ready()

  await waitFor(() => expect(result.current.sets[0]?.sync).toBe('synced'))
  expect(api.saveSet).toHaveBeenCalledWith({
    day: '2026-11-16',
    programDayId: 'd1',
    exerciseId: 'presse',
    setNumber: 1,
    loadKg: 40,
    reps: 10,
  })
  expect(localStorage.getItem(QUEUE)).toBeNull()
})

test('au retour du réseau, les séries en échec repartent toutes seules', async () => {
  api.saveSet.mockRejectedValueOnce(new Error('Failed to fetch'))
  const { result } = await ready()
  await act(() => result.current.logSet({ exerciseId: 'presse', loadKg: 40, reps: 10 }))
  expect(result.current.sets[0].sync).toBe('failed')

  await act(async () => {
    window.dispatchEvent(new Event('online'))
  })

  await waitFor(() => expect(result.current.sets[0].sync).toBe('synced'))
  expect(api.saveSet).toHaveBeenCalledTimes(2)
})

test('de retour dans l’app, les séries en échec repartent toutes seules', async () => {
  api.saveSet.mockRejectedValueOnce(new Error('Failed to fetch'))
  const { result } = await ready()
  await act(() => result.current.logSet({ exerciseId: 'presse', loadKg: 40, reps: 10 }))

  await act(async () => {
    document.dispatchEvent(new Event('visibilitychange'))
  })

  await waitFor(() => expect(result.current.sets[0].sync).toBe('synced'))
})

test('une série d’un jour précédent restée sur l’appareil part au chargement suivant', async () => {
  localStorage.setItem(
    queueOf('2026-11-15'),
    JSON.stringify([{ exerciseId: 'presse', setNumber: 1, loadKg: 40, reps: 10, programDayId: 'd7' }]),
  )

  const { result } = await ready()

  await waitFor(() => expect(localStorage.getItem(queueOf('2026-11-15'))).toBeNull())
  expect(api.saveSet).toHaveBeenCalledWith({
    day: '2026-11-15',
    programDayId: 'd7',
    exerciseId: 'presse',
    setNumber: 1,
    loadKg: 40,
    reps: 10,
  })
  // Les séries du jour affiché ne s'en mêlent pas.
  expect(result.current.sets).toEqual([])
  expect(result.current.queuedElsewhere).toBe(0)
})

test('une ancienne série sans jour de programme retrouve celui de son jour de la semaine', async () => {
  api.fetchProgramDay.mockImplementation(async (weekday: number) =>
    weekday === 4 ? { ...programDay, id: 'd4', weekday: 4 } : programDay,
  )
  localStorage.setItem(queueOf('2026-11-12'), JSON.stringify([{ exerciseId: 'curl', setNumber: 2, loadKg: 25, reps: 12 }]))

  await ready()

  await waitFor(() => expect(localStorage.getItem(queueOf('2026-11-12'))).toBeNull())
  // Jeudi 12 novembre : le jour de programme du jeudi.
  expect(api.fetchProgramDay).toHaveBeenCalledWith(4)
  expect(api.saveSet).toHaveBeenCalledWith(expect.objectContaining({ day: '2026-11-12', programDayId: 'd4', setNumber: 2 }))
})

test('hors réseau, une série d’un jour précédent reste sur l’appareil et se compte', async () => {
  api.saveSet.mockRejectedValue(new Error('Failed to fetch'))
  localStorage.setItem(
    queueOf('2026-11-15'),
    JSON.stringify([{ exerciseId: 'presse', setNumber: 1, loadKg: 40, reps: 10, programDayId: 'd7' }]),
  )

  const { result } = await ready()

  await waitFor(() => expect(result.current.queuedElsewhere).toBe(1))
  expect(localStorage.getItem(queueOf('2026-11-15'))).not.toBeNull()
})

test('une écriture qui répond après minuit ne mélange pas les jours', async () => {
  let resolveSave = () => {}
  const inFlight: (() => void)[] = []
  api.saveSet
    .mockImplementationOnce(() => new Promise<void>((resolve) => (resolveSave = resolve)))
    // Le renvoi des séries de mardi reste en vol : elles sont « en attente » quand lundi répond.
    .mockImplementation(() => new Promise<void>((resolve) => inFlight.push(resolve)))
  localStorage.setItem(
    queueOf('2026-11-17'),
    JSON.stringify([{ exerciseId: 'curl', setNumber: 1, loadKg: 25, reps: 12, programDayId: 'd2' }]),
  )
  const view = renderHook(({ date }) => useSessionLog(date), { initialProps: { date: monday } })
  await waitFor(() => expect(view.result.current.loading).toBe(false))
  let logging: Promise<void> = Promise.resolve()
  act(() => {
    logging = view.result.current.logSet({ exerciseId: 'presse', loadKg: 40, reps: 10 })
  })

  // Minuit passe, l'écran suit mardi.
  view.rerender({ date: tuesday })
  await waitFor(() => expect(api.fetchSetsOfDay).toHaveBeenLastCalledWith('2026-11-17'))
  await waitFor(() => expect(view.result.current.sets).toHaveLength(1))

  await act(async () => {
    resolveSave()
    await logging
  })

  // Lundi : la série est en base, sa file est vide. Mardi : sa série est toujours là.
  expect(localStorage.getItem(QUEUE)).toBeNull()
  expect(JSON.parse(localStorage.getItem(queueOf('2026-11-17')) ?? '[]')).toMatchObject([{ exerciseId: 'curl', setNumber: 1 }])
  expect(view.result.current.sets).toMatchObject([{ exerciseId: 'curl', setNumber: 1 }])

  // Un seul envoi des jours précédents à la fois, pour tout le module : celui resté en vol se
  // termine ici, pour ne pas retenir les tests suivants.
  await act(async () => {
    inFlight.forEach((release) => release())
  })
})

test('supprimer une série dont la correction a échoué la supprime aussi en base', async () => {
  api.fetchSetsOfDay.mockResolvedValue(setsOf('presse', 1, 40, 10))
  api.saveSet.mockRejectedValueOnce(new Error('Failed to fetch'))
  const { result } = await ready()
  await act(() => result.current.updateSet(result.current.sets[0].key, { loadKg: 42.5, reps: 10 }))
  expect(result.current.sets[0].sync).toBe('failed')

  await act(() => result.current.deleteLastSet('presse'))

  // La série 1 est en base avec ses anciennes valeurs : sans suppression, elle reviendrait au rechargement.
  expect(api.deleteSet).toHaveBeenCalledWith({ day: '2026-11-16', programDayId: 'd1', exerciseId: 'presse', setNumber: 1 })
  expect(result.current.sets).toHaveLength(0)
})

test('des séries d’un jour précédent parties, la séance du jour se choisit à nouveau, sur l’historique complet', async () => {
  const calls: string[] = []
  api.saveSet.mockImplementation(async () => {
    calls.push('envoi')
  })
  api.fetchNextProgramDay.mockImplementation(async () => {
    calls.push('choix')
    return programDay
  })
  localStorage.setItem(
    queueOf('2026-11-15'),
    JSON.stringify([{ exerciseId: 'presse', setNumber: 1, loadKg: 40, reps: 10, programDayId: 'd7' }]),
  )

  await ready()

  // La séance d'hier, finie hors réseau, compte pour choisir celle d'aujourd'hui : un second choix
  // suit l'envoi. Le chargement, lui, n'attend jamais cet envoi.
  await waitFor(() => expect(calls.slice(-2)).toEqual(['envoi', 'choix']))
  expect(api.fetchNextProgramDay).toHaveBeenCalledTimes(2)
})

test('des séries d’un jour précédent parties, le journal l’annonce pour qu’Aujourd’hui relise ses séances', async () => {
  localStorage.setItem(
    queueOf('2026-11-15'),
    JSON.stringify([{ exerciseId: 'presse', setNumber: 1, loadKg: 40, reps: 10, programDayId: 'd7' }]),
  )

  const { result } = await ready()

  await waitFor(() => expect(result.current.earlierSent).toBe(1))
})

test('sans série d’un jour précédent, rien n’est annoncé', async () => {
  const { result } = await ready()

  expect(result.current.earlierSent).toBe(0)
})

test('au retour du réseau, des séries d’un jour précédent parties, la séance du jour se choisit à nouveau', async () => {
  api.saveSet.mockRejectedValue(new Error('Failed to fetch'))
  localStorage.setItem(
    queueOf('2026-11-15'),
    JSON.stringify([{ exerciseId: 'presse', setNumber: 1, loadKg: 40, reps: 10, programDayId: 'd7' }]),
  )
  const { result } = await ready()
  // L'envoi des jours précédents ne retient pas le chargement : son résultat arrive juste après.
  await waitFor(() => expect(result.current.queuedElsewhere).toBe(1))
  expect(api.fetchNextProgramDay).toHaveBeenCalledTimes(1)

  api.saveSet.mockResolvedValue(undefined)
  act(() => {
    window.dispatchEvent(new Event('online'))
  })

  // Aucune série aujourd'hui : la séance suivante tient maintenant compte de celle d'hier.
  await waitFor(() => expect(api.fetchNextProgramDay).toHaveBeenCalledTimes(2))
  await waitFor(() => expect(result.current.queuedElsewhere).toBe(0))
})
