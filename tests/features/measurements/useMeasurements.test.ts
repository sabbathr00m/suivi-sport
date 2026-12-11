import { act, renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

const api = vi.hoisted(() => ({
  fetchMeasurements: vi.fn(),
  fetchWeighIns: vi.fn(),
  saveWeighIn: vi.fn(),
  saveTapeMeasurement: vi.fn(),
}))

vi.mock('../../../src/features/measurements/measurementsApi', () => api)

import { useMeasurements } from '../../../src/features/measurements/useMeasurements'
import { addDays } from '../../../src/lib/domain/week'
import { weighInOf, type WeighInSource } from '../../../src/lib/domain/weight'

// Mercredi 18 novembre 2026, 8h à Paris.
const date = new Date('2026-11-18T07:00:00Z')

const measure = (measuredOn: string, weightKg: number, waistCm = 95) => ({
  measuredOn,
  weightKg,
  waistCm,
  armCm: null,
  thighCm: null,
  chestCm: null,
})

const entry = (weightKg: number | null, waistCm: number | null = 94) => ({
  weightKg,
  waistCm,
  armCm: null,
  thighCm: null,
  chestCm: null,
})

/** Pesée horodatée telle que la lit `fetchWeighIns` (novembre : Paris = UTC+1). */
const timed = (at: string, kg: number, source: WeighInSource = 'sante') => weighInOf({ at, kg, source })

beforeEach(() => {
  Object.values(api).forEach((fn) => fn.mockReset())
  api.fetchMeasurements.mockResolvedValue([])
  api.fetchWeighIns.mockResolvedValue([])
  api.saveWeighIn.mockResolvedValue(undefined)
  api.saveTapeMeasurement.mockResolvedValue(undefined)
  // L'heure d'une pesée saisie vient de l'horloge à l'enregistrement.
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(date)
})

afterEach(() => {
  vi.useRealTimers()
})

async function ready() {
  const hook = renderHook(() => useMeasurements(date))
  await waitFor(() => expect(hook.result.current.loading).toBe(false))
  return hook
}

// Pesée hebdomadaire (choix de Brayan) : la dernière pesée, jamais une moyenne sur 7 jours.
test('la dernière pesée, sa date et les pesées de la courbe', async () => {
  api.fetchMeasurements.mockResolvedValue([
    measure('2026-11-01', 90),
    measure('2026-11-08', 89.4),
    measure('2026-11-15', 89),
  ])

  const { result } = await ready()

  expect(result.current.lastWeighIn).toEqual({ day: '2026-11-15', value: 89 })
  expect(result.current.weighIns).toEqual([
    { day: '2026-11-01', value: 90 },
    { day: '2026-11-08', value: 89.4 },
    { day: '2026-11-15', value: 89 },
  ])
})

test('la mesure du jour remplace la précédente', async () => {
  api.fetchMeasurements.mockResolvedValue([measure('2026-11-15', 91), measure('2026-11-18', 92)])
  const { result } = await ready()

  await act(() => result.current.save(entry(90)))

  // Le poids part en pesée horodatée, le tour de taille en mensurations du jour (11/12/2026) :
  // la ligne hebdomadaire du jour garde son poids, prend le nouveau tour de taille.
  expect(result.current.measurements.filter((m) => m.measuredOn === '2026-11-18')).toEqual([
    measure('2026-11-18', 92, 94),
  ])
  expect(result.current.weighIns).toEqual([
    { day: '2026-11-15', value: 91 },
    { day: '2026-11-18', value: 90 },
  ])
  expect(api.saveWeighIn).toHaveBeenCalledWith({ at: '2026-11-18T07:00:00.000Z', kg: 90 })
  expect(api.saveTapeMeasurement).toHaveBeenCalledWith('2026-11-18', {
    waistCm: 94,
    armCm: null,
    thighCm: null,
    chestCm: null,
  })
})

test('les mesures optionnelles partent quand elles sont renseignées', async () => {
  const { result } = await ready()

  let saved = false
  await act(async () => {
    saved = await result.current.save({ ...entry(89), armCm: 36.5 })
  })

  expect(saved).toBe(true)
  expect(api.saveTapeMeasurement).toHaveBeenCalledWith(
    '2026-11-18',
    expect.objectContaining({ armCm: 36.5, thighCm: null, chestCm: null }),
  )
  expect(result.current.error).toBeNull()
})

test('la tendance en kg par semaine', async () => {
  // Du 31 octobre au 18 novembre : 19 matins, sur 18 jours, la garde du plateau.
  api.fetchMeasurements.mockResolvedValue(
    Array.from({ length: 19 }, (_, i) => measure(addDays('2026-10-31', i), 92 - i * 0.1)),
  )

  const { result } = await ready()

  // −0,1 kg par jour, mais le lissage sur 7 jours adoucit le début de la série ; arrondi au centième.
  expect(result.current.trendKgPerWeek).toBe(-0.61)
})

test('deux matins de suite après trois semaines sans pesée : pas de tendance (relecture du 11/12/2026)', async () => {
  // L'écart d'un jour, multiplié par 7, ferait « +4,2 kg par semaine sur 3 semaines ».
  api.fetchWeighIns.mockResolvedValue([
    timed('2026-11-17T06:30:00.000Z', 82),
    timed('2026-11-18T06:30:00.000Z', 82.6),
  ])
  api.fetchMeasurements.mockResolvedValue([measure('2026-10-01', 84)])

  const { result } = await ready()

  expect(result.current.lastWeighIn).toEqual({ day: '2026-11-18', value: 82.6 })
  expect(result.current.trendKgPerWeek).toBeNull()
})

test('sous deux pesées dans la fenêtre, pas de tendance', async () => {
  api.fetchMeasurements.mockResolvedValue([measure('2026-10-01', 92), measure('2026-11-15', 89)])

  const { result } = await ready()

  expect(result.current.trendKgPerWeek).toBeNull()
})

test('le tour de taille : le dernier, et son écart sur 4 semaines', async () => {
  api.fetchMeasurements.mockResolvedValue([measure('2026-10-21', 90, 96), measure('2026-11-18', 89, 94)])

  const { result } = await ready()

  expect(result.current.waist).toEqual({ lastCm: 94, deltaCm4Weeks: -2 })
})

test('sans aucune mesure, rien n’est inventé', async () => {
  const { result } = await ready()

  expect(result.current.lastWeighIn).toBeNull()
  expect(result.current.trendKgPerWeek).toBeNull()
  expect(result.current.waist).toEqual({ lastCm: null, deltaCm4Weeks: null })
})

test('une erreur d’enregistrement est signalée, la mesure reste affichée', async () => {
  api.saveWeighIn.mockRejectedValue(new Error('Failed to fetch'))
  const { result } = await ready()

  let saved = true
  await act(async () => {
    saved = await result.current.save(entry(89))
  })

  expect(saved).toBe(false)
  expect(result.current.error).toBe(
    'La mesure n’a pas été enregistrée. Elle reste affichée ; réessayez quand le réseau revient.',
  )
  expect(result.current.lastWeighIn).toEqual({ day: '2026-11-18', value: 89 })
})

const SAVE_ERROR = 'La mesure n’a pas été enregistrée. Elle reste affichée ; réessayez quand le réseau revient.'

const backInApp = () =>
  act(() => {
    document.dispatchEvent(new Event('visibilitychange'))
  })

// Relecture du 11/12/2026 : le retour dans l'app relit les mesures ; une saisie en échec n'est pas
// en base, elle reste affichée comme le dit le message.
test('une saisie en échec reste affichée, avec son message, après la relecture du retour dans l’app', async () => {
  api.saveWeighIn.mockRejectedValue(new Error('Failed to fetch'))
  api.saveTapeMeasurement.mockRejectedValue(new Error('Failed to fetch'))
  const { result } = await ready()
  await act(() => result.current.save(entry(89, 94)))

  // Premier retour, toujours hors réseau : la relecture échoue, le message reste celui de la saisie.
  api.fetchWeighIns.mockRejectedValueOnce(new Error('Failed to fetch'))
  backInApp()
  await waitFor(() => expect(api.fetchWeighIns).toHaveBeenCalledTimes(2))
  await waitFor(() => expect(result.current.loading).toBe(false))
  expect(result.current.error).toBe(SAVE_ERROR)

  // Second retour, le réseau revenu : la base n'a rien, la saisie est toujours là.
  backInApp()
  await waitFor(() => expect(api.fetchWeighIns).toHaveBeenCalledTimes(3))
  await waitFor(() => expect(result.current.loading).toBe(false))
  expect(result.current.lastWeighIn).toEqual({ day: '2026-11-18', value: 89 })
  expect(result.current.waist.lastCm).toBe(94)
  expect(result.current.error).toBe(SAVE_ERROR)
  // Rien n'est renvoyé tout seul : c'est à Brayan de ressaisir.
  expect(api.saveWeighIn).toHaveBeenCalledTimes(1)
})

test('une nouvelle saisie de la même chose recouvre celle en échec', async () => {
  api.saveWeighIn.mockRejectedValueOnce(new Error('Failed to fetch'))
  api.saveTapeMeasurement.mockRejectedValueOnce(new Error('Failed to fetch'))
  const { result } = await ready()
  await act(() => result.current.save(entry(89, 94)))

  // Dix minutes plus tard, avec du réseau : même matinée, même jour.
  vi.setSystemTime(new Date('2026-11-18T07:10:00Z'))
  let saved = false
  await act(async () => {
    saved = await result.current.save(entry(88.6, 93.5))
  })
  expect(saved).toBe(true)
  expect(result.current.error).toBeNull()

  // La base a la seconde saisie : la première n'est plus rejouée par-dessus.
  api.fetchWeighIns.mockResolvedValue([timed('2026-11-18T07:10:00.000Z', 88.6, 'manuel')])
  api.fetchMeasurements.mockResolvedValue([{ ...measure('2026-11-18', 0, 93.5), weightKg: null }])
  backInApp()
  await waitFor(() => expect(api.fetchWeighIns).toHaveBeenCalledTimes(2))
  await waitFor(() => expect(result.current.loading).toBe(false))
  expect(result.current.lastWeighIn).toEqual({ day: '2026-11-18', value: 88.6 })
  expect(result.current.waist.lastCm).toBe(93.5)
  expect(result.current.count).toBe(2)
  expect(result.current.error).toBeNull()
})

test('une saisie réussie d’autre chose laisse affichée, et signalée, celle en échec', async () => {
  api.saveTapeMeasurement.mockRejectedValueOnce(new Error('Failed to fetch'))
  const { result } = await ready()
  await act(() => result.current.save(entry(null, 94)))

  await act(() => result.current.save(entry(89, null)))

  expect(result.current.waist.lastCm).toBe(94)
  expect(result.current.lastWeighIn).toEqual({ day: '2026-11-18', value: 89 })
  expect(result.current.error).toBe(SAVE_ERROR)
})

// Contre-vérification du 11/12/2026 : une saisie ratée comptait comme mesure faite, et le rappel de
// la semaine, seule entrée vers « Nouvelle mesure » sur Aujourd'hui, ne revenait plus de la journée.
test('une saisie en échec s’affiche sans compter comme mesure faite : le rappel de la semaine revient', async () => {
  api.fetchMeasurements.mockResolvedValue([measure('2026-11-03', 90, 96)])
  api.saveWeighIn.mockRejectedValue(new Error('Failed to fetch'))
  api.saveTapeMeasurement.mockRejectedValue(new Error('Failed to fetch'))
  const { result } = await ready()
  await act(() => result.current.save(entry(89, 94)))

  // Affichée, avec son message…
  expect(result.current.lastWeighIn).toEqual({ day: '2026-11-18', value: 89 })
  expect(result.current.waist.lastCm).toBe(94)
  expect(result.current.error).toBe(SAVE_ERROR)
  // … mais pas en base : les jours repères restent ceux de la dernière mesure enregistrée.
  expect(result.current.lastWeighInDay).toBe('2026-11-03')
  expect(result.current.lastWaistDay).toBe('2026-11-03')
  expect(result.current.firstDay).toBe('2026-11-03')
  expect(result.current.count).toBe(1)

  // De même après la relecture du retour dans l'app.
  backInApp()
  await waitFor(() => expect(api.fetchMeasurements).toHaveBeenCalledTimes(2))
  await waitFor(() => expect(result.current.loading).toBe(false))
  expect(result.current.waist.lastCm).toBe(94)
  expect(result.current.lastWaistDay).toBe('2026-11-03')
  expect(result.current.lastWeighInDay).toBe('2026-11-03')
})

test('une pesée ratée avant midi est recouverte par la ressaisie de l’après-midi', async () => {
  api.saveWeighIn.mockRejectedValueOnce(new Error('Failed to fetch'))
  const { result } = await ready()
  // 11 h 50 à Paris, hors réseau.
  vi.setSystemTime(new Date('2026-11-18T10:50:00Z'))
  await act(() => result.current.save(entry(89, null)))
  expect(result.current.error).toBe(SAVE_ERROR)

  // 12 h 05, le réseau revenu : la ressaisie est une pesée du soir, et elle lève le message.
  vi.setSystemTime(new Date('2026-11-18T11:05:00Z'))
  let saved = false
  await act(async () => {
    saved = await result.current.save(entry(88.8, null))
  })
  expect(saved).toBe(true)
  expect(result.current.error).toBeNull()
  expect(result.current.lastWeighIn).toBeNull()
  expect(result.current.evenings).toEqual([{ day: '2026-11-18', value: 88.8 }])
  expect(result.current.lastWeighInDay).toBe('2026-11-18')
})

test('une saisie plus ancienne, ratée après une plus récente du même jour, ne repasse pas par-dessus', async () => {
  let rejectFirst: (error: Error) => void = () => {}
  api.saveTapeMeasurement.mockImplementationOnce(
    () =>
      new Promise((_, reject) => {
        rejectFirst = reject
      }),
  )
  const { result } = await ready()

  // 93 cm : l'envoi traîne. La feuille refermée puis rouverte, Brayan corrige : 91,5 cm, enregistré.
  let first: Promise<boolean> = Promise.resolve(true)
  act(() => {
    first = result.current.save(entry(null, 93))
  })
  let saved = false
  await act(async () => {
    saved = await result.current.save(entry(null, 91.5))
  })
  expect(saved).toBe(true)
  expect(result.current.waist.lastCm).toBe(91.5)

  // Retour dans l'app, la base a 91,5 : le premier envoi, toujours en cours, ne repasse pas dessus.
  api.fetchMeasurements.mockResolvedValue([{ ...measure('2026-11-18', 0, 91.5), weightKg: null }])
  backInApp()
  await waitFor(() => expect(api.fetchMeasurements).toHaveBeenCalledTimes(2))
  await waitFor(() => expect(result.current.loading).toBe(false))
  expect(result.current.waist.lastCm).toBe(91.5)

  // Il échoue enfin : rien ne repasse, aucun message, ni maintenant ni à la relecture suivante.
  let firstSaved = true
  await act(async () => {
    rejectFirst(new Error('Failed to fetch'))
    firstSaved = await first
  })
  expect(firstSaved).toBe(false)
  expect(result.current.waist.lastCm).toBe(91.5)
  expect(result.current.error).toBeNull()

  backInApp()
  await waitFor(() => expect(api.fetchMeasurements).toHaveBeenCalledTimes(3))
  await waitFor(() => expect(result.current.loading).toBe(false))
  expect(result.current.waist.lastCm).toBe(91.5)
  expect(result.current.error).toBeNull()
})

test('une saisie à moitié enregistrée : la pesée compte, le tour de taille raté reste affiché et signalé', async () => {
  api.saveTapeMeasurement.mockRejectedValueOnce(new Error('Failed to fetch'))
  const { result } = await ready()
  let saved = true
  await act(async () => {
    saved = await result.current.save(entry(89, 94))
  })
  expect(saved).toBe(false)
  expect(result.current.error).toBe(SAVE_ERROR)
  expect(result.current.lastWeighInDay).toBe('2026-11-18')
  expect(result.current.lastWaistDay).toBeNull()
  expect(result.current.waist.lastCm).toBe(94)
  expect(result.current.count).toBe(1)

  // Relue, la pesée en base ne se double pas ; le tour de taille reste en échec.
  api.fetchWeighIns.mockResolvedValue([timed('2026-11-18T07:00:00.000Z', 89, 'manuel')])
  backInApp()
  await waitFor(() => expect(api.fetchWeighIns).toHaveBeenCalledTimes(2))
  await waitFor(() => expect(result.current.loading).toBe(false))
  expect(result.current.count).toBe(1)
  expect(result.current.lastWeighIn).toEqual({ day: '2026-11-18', value: 89 })
  expect(result.current.waist.lastCm).toBe(94)
  expect(result.current.error).toBe(SAVE_ERROR)

  // La ressaisie du tour de taille seul lève le message.
  await act(() => result.current.save(entry(null, 94)))
  expect(result.current.error).toBeNull()
  expect(result.current.lastWaistDay).toBe('2026-11-18')
  expect(api.saveWeighIn).toHaveBeenCalledTimes(1)
})

// Dernier contrôle du 11/12/2026 : une saisie en échec n'était jamais rapprochée de la base, et son
// message (le bandeau d'Aujourd'hui avec lui) restait alors que tout y était.
test('une écriture passée dont la réponse s’est perdue : la relecture la trouve en base et lève le message', async () => {
  api.saveWeighIn.mockRejectedValueOnce(new Error('Load failed'))
  api.saveTapeMeasurement.mockRejectedValueOnce(new Error('Load failed'))
  const { result } = await ready()
  await act(() => result.current.save(entry(89, 93.25)))
  expect(result.current.error).toBe(SAVE_ERROR)

  // La base a la pesée à son instant, et le tour de taille arrondi à un chiffre après la virgule.
  api.fetchWeighIns.mockResolvedValue([timed('2026-11-18T07:00:00.000Z', 89, 'manuel')])
  api.fetchMeasurements.mockResolvedValue([{ ...measure('2026-11-18', 0, 93.3), weightKg: null }])
  backInApp()
  await waitFor(() => expect(api.fetchWeighIns).toHaveBeenCalledTimes(2))
  await waitFor(() => expect(result.current.loading).toBe(false))
  expect(result.current.error).toBeNull()
  expect(result.current.lastWeighIn).toEqual({ day: '2026-11-18', value: 89 })
  expect(result.current.waist.lastCm).toBe(93.3)
  expect(result.current.lastWaistDay).toBe('2026-11-18')
  expect(result.current.count).toBe(2)
})

test('une saisie en échec refaite sur un autre écran : la relecture la retire, la plus récente s’affiche', async () => {
  api.saveWeighIn.mockRejectedValueOnce(new Error('Failed to fetch'))
  api.saveTapeMeasurement.mockRejectedValueOnce(new Error('Failed to fetch'))
  const { result } = await ready()
  await act(() => result.current.save(entry(89, 94)))

  // Refaite sur Corps vingt minutes plus tard : 88,8 kg, et le même tour de taille.
  api.fetchWeighIns.mockResolvedValue([timed('2026-11-18T07:20:00.000Z', 88.8, 'manuel')])
  api.fetchMeasurements.mockResolvedValue([{ ...measure('2026-11-18', 0, 94), weightKg: null }])
  backInApp()
  await waitFor(() => expect(api.fetchWeighIns).toHaveBeenCalledTimes(2))
  await waitFor(() => expect(result.current.loading).toBe(false))
  expect(result.current.error).toBeNull()
  expect(result.current.lastWeighIn).toEqual({ day: '2026-11-18', value: 88.8 })
})

test('une pesée de la balance ne recouvre pas une saisie à la main en échec, ni des mensurations différentes', async () => {
  api.saveWeighIn.mockRejectedValueOnce(new Error('Failed to fetch'))
  api.saveTapeMeasurement.mockRejectedValueOnce(new Error('Failed to fetch'))
  const { result } = await ready()
  await act(() => result.current.save(entry(89, 94)))

  // La balance pèse une demi-heure plus tard ; la base a un autre tour de taille pour le jour.
  api.fetchWeighIns.mockResolvedValue([timed('2026-11-18T07:30:00.000Z', 89.6)])
  api.fetchMeasurements.mockResolvedValue([{ ...measure('2026-11-18', 0, 95), weightKg: null }])
  backInApp()
  await waitFor(() => expect(api.fetchWeighIns).toHaveBeenCalledTimes(2))
  await waitFor(() => expect(result.current.loading).toBe(false))
  // La saisie à la main l'emporte, toujours affichée et signalée.
  expect(result.current.error).toBe(SAVE_ERROR)
  expect(result.current.lastWeighIn).toEqual({ day: '2026-11-18', value: 89 })
  expect(result.current.waist.lastCm).toBe(94)
})

// Relecture finale du 11/12/2026 : la base arrondit l'écriture décimale (numeric(5,1)), pas le
// nombre binaire, où 93,05 vaut 93,0499…
test('un tour de taille à deux décimales part arrondi comme la base le garde, et sa réponse perdue se retrouve', async () => {
  api.saveTapeMeasurement.mockRejectedValueOnce(new Error('Load failed'))
  const { result } = await ready()
  await act(() => result.current.save(entry(null, 93.05)))
  expect(api.saveTapeMeasurement).toHaveBeenCalledWith('2026-11-18', {
    waistCm: 93.1,
    armCm: null,
    thighCm: null,
    chestCm: null,
  })
  expect(result.current.waist.lastCm).toBe(93.1)
  expect(result.current.error).toBe(SAVE_ERROR)

  // L'écriture était passée : la base a 93,1.
  api.fetchMeasurements.mockResolvedValue([{ ...measure('2026-11-18', 0, 93.1), weightKg: null }])
  backInApp()
  await waitFor(() => expect(api.fetchMeasurements).toHaveBeenCalledTimes(2))
  await waitFor(() => expect(result.current.loading).toBe(false))
  expect(result.current.error).toBeNull()
  expect(result.current.lastWaistDay).toBe('2026-11-18')
})

test('un tour de taille à deux décimales vraiment perdu n’est pas confondu avec la valeur voisine en base', async () => {
  // Le matin, 93 est en base ; l'après-midi, 93,05 (93,1 une fois arrondi) ne part pas.
  api.fetchMeasurements.mockResolvedValue([{ ...measure('2026-11-18', 0, 93), weightKg: null }])
  api.saveTapeMeasurement.mockRejectedValueOnce(new Error('Failed to fetch'))
  const { result } = await ready()
  await act(() => result.current.save(entry(null, 93.05)))

  backInApp()
  await waitFor(() => expect(api.fetchMeasurements).toHaveBeenCalledTimes(2))
  await waitFor(() => expect(result.current.loading).toBe(false))
  expect(result.current.error).toBe(SAVE_ERROR)
  expect(result.current.waist.lastCm).toBe(93.1)
})

test('une lecture partie avant une saisie ratée ne la retire pas, même si elle lit la même valeur', async () => {
  // En base le matin : 93. Une relecture part sur un réseau lent.
  api.fetchMeasurements.mockResolvedValue([{ ...measure('2026-11-18', 0, 93), weightKg: null }])
  const { result } = await ready()
  let answer: (rows: unknown[]) => void = () => {}
  api.fetchMeasurements.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)))
  backInApp()
  await waitFor(() => expect(api.fetchMeasurements).toHaveBeenCalledTimes(2))

  // Pendant ce temps : 94 enregistré, puis 93 qui ne part pas. La base a 94.
  await act(() => result.current.save(entry(null, 94)))
  api.saveTapeMeasurement.mockRejectedValueOnce(new Error('Failed to fetch'))
  await act(() => result.current.save(entry(null, 93)))

  // La relecture répond avec la base d'avant : 93, qui n'est pas la saisie ratée.
  await act(async () => answer([{ ...measure('2026-11-18', 0, 93), weightKg: null }]))
  await waitFor(() => expect(result.current.loading).toBe(false))
  expect(result.current.error).toBe(SAVE_ERROR)
  expect(result.current.waist.lastCm).toBe(93)
})

test('une lecture partie pendant l’envoi, et revenue avant son échec, qui a l’écriture : rien n’est signalé', async () => {
  const { result } = await ready()
  let fail: (error: Error) => void = () => {}
  api.saveTapeMeasurement.mockImplementationOnce(() => new Promise((_, reject) => (fail = reject)))
  let saved: Promise<boolean> = Promise.resolve(true)
  act(() => {
    saved = result.current.save(entry(null, 92.5))
  })

  // Retour dans l'app pendant l'envoi : la base a déjà l'écriture.
  api.fetchMeasurements.mockResolvedValue([{ ...measure('2026-11-18', 0, 92.5), weightKg: null }])
  backInApp()
  await waitFor(() => expect(api.fetchMeasurements).toHaveBeenCalledTimes(2))
  await waitFor(() => expect(result.current.loading).toBe(false))

  // Puis la réponse de l'envoi se perd.
  await act(async () => {
    fail(new Error('Load failed'))
    await saved
  })
  expect(result.current.error).toBeNull()
  expect(result.current.waist.lastCm).toBe(92.5)
  expect(result.current.lastWaistDay).toBe('2026-11-18')
})

test('lue ou pas : « loaded » ne passe à vrai qu’avec une lecture réussie, et une saisie relit l’historique illisible', async () => {
  api.fetchMeasurements.mockRejectedValueOnce(new Error('Failed to fetch'))
  const { result } = await ready()
  expect(result.current.loaded).toBe(false)

  api.fetchMeasurements.mockResolvedValue([measure('2026-11-15', 89)])
  await act(() => result.current.save(entry(88.6, null)))
  await waitFor(() => expect(result.current.loaded).toBe(true))
  expect(api.fetchMeasurements).toHaveBeenCalledTimes(2)
  expect(result.current.error).toBeNull()
  expect(result.current.waists.map((point) => point.day)).toEqual(['2026-11-15'])
})

test('un chargement raté est signalé', async () => {
  api.fetchMeasurements.mockRejectedValue(new Error('Failed to fetch'))

  const { result } = await ready()

  expect(result.current.error).toBe('Les mesures n’ont pas pu être chargées.')
})

test('une relecture après un chargement raté', async () => {
  api.fetchMeasurements.mockRejectedValueOnce(new Error('Failed to fetch'))
  const { result } = await ready()
  expect(result.current.error).toBe('Les mesures n’ont pas pu être chargées.')

  api.fetchMeasurements.mockResolvedValueOnce([measure('2026-11-15', 89)])
  act(() => result.current.reload())

  await waitFor(() => expect(result.current.lastWeighIn).toEqual({ day: '2026-11-15', value: 89 }))
  expect(result.current.error).toBeNull()
})

// Deux pesées par jour (11/12/2026) : le matin fait la série, le soir est à part.
test('le poids du matin est la première pesée avant midi, le soir est à part', async () => {
  api.fetchWeighIns.mockResolvedValue([
    timed('2026-11-17T06:05:00Z', 90.2),
    timed('2026-11-17T06:40:00Z', 89.9),
    timed('2026-11-17T18:30:00Z', 91.1),
    timed('2026-11-18T06:10:00Z', 90),
  ])

  const { result } = await ready()

  expect(result.current.weighIns).toEqual([
    { day: '2026-11-17', value: 90.2 },
    { day: '2026-11-18', value: 90 },
  ])
  expect(result.current.evenings).toEqual([{ day: '2026-11-17', value: 91.1 }])
  expect(result.current.lastWeighIn).toEqual({ day: '2026-11-18', value: 90 })
  expect(result.current.lastScaleDay).toBe('2026-11-18')
})

test('une saisie du soir va dans les pesées du soir, sans toucher au poids du matin', async () => {
  api.fetchWeighIns.mockResolvedValue([timed('2026-11-18T06:10:00Z', 90)])
  const { result } = await ready()

  // 19 h à Paris.
  vi.setSystemTime(new Date('2026-11-18T18:00:00Z'))
  await act(() => result.current.save(entry(91.2, null)))

  expect(api.saveWeighIn).toHaveBeenCalledWith({ at: '2026-11-18T18:00:00.000Z', kg: 91.2 })
  expect(result.current.evenings).toEqual([{ day: '2026-11-18', value: 91.2 }])
  expect(result.current.lastWeighIn).toEqual({ day: '2026-11-18', value: 90 })
  // Le jour de la dernière pesée, matin ou soir : il compte pour le rappel de la semaine.
  expect(result.current.lastWeighInDay).toBe('2026-11-18')
})

test('deux saisies dans la même demi-journée : la dernière fait foi, et l’emporte sur la balance', async () => {
  api.fetchWeighIns.mockResolvedValue([timed('2026-11-18T06:10:00Z', 90)])
  const { result } = await ready()

  vi.setSystemTime(new Date('2026-11-18T07:00:00Z'))
  await act(() => result.current.save(entry(89.6, null)))
  vi.setSystemTime(new Date('2026-11-18T07:05:00Z'))
  await act(() => result.current.save(entry(89.4, null)))

  expect(result.current.lastWeighIn).toEqual({ day: '2026-11-18', value: 89.4 })
})

test('tour de taille seul : aucune pesée n’est envoyée ; poids seul : aucune mensuration', async () => {
  const { result } = await ready()

  await act(() => result.current.save(entry(null, 93.5)))
  expect(api.saveWeighIn).not.toHaveBeenCalled()
  expect(api.saveTapeMeasurement).toHaveBeenCalledWith('2026-11-18', {
    waistCm: 93.5,
    armCm: null,
    thighCm: null,
    chestCm: null,
  })
  expect(result.current.waist.lastCm).toBe(93.5)
  expect(result.current.lastWeighIn).toBeNull()

  api.saveTapeMeasurement.mockClear()
  await act(() => result.current.save(entry(89, null)))
  expect(api.saveWeighIn).toHaveBeenCalledWith({ at: '2026-11-18T07:00:00.000Z', kg: 89 })
  expect(api.saveTapeMeasurement).not.toHaveBeenCalled()
})

test('une nouvelle saisie de mensurations remplace celle du jour, champs vides compris', async () => {
  api.fetchMeasurements.mockResolvedValue([
    { measuredOn: '2026-11-18', weightKg: null, waistCm: 94, armCm: 63, thighCm: null, chestCm: null },
  ])
  const { result } = await ready()

  // Le bras noté par erreur ce matin s'efface en ressaisissant le tour de taille seul.
  await act(() => result.current.save(entry(null, 93.8)))

  expect(result.current.measurements).toEqual([
    { measuredOn: '2026-11-18', weightKg: null, waistCm: 93.8, armCm: null, thighCm: null, chestCm: null },
  ])
  expect(api.saveTapeMeasurement).toHaveBeenCalledWith('2026-11-18', {
    waistCm: 93.8,
    armCm: null,
    thighCm: null,
    chestCm: null,
  })
})

test('une pesée horodatée l’emporte sur l’ancienne pesée hebdomadaire du même jour', async () => {
  api.fetchMeasurements.mockResolvedValue([measure('2026-11-15', 91), measure('2026-11-17', 90.5)])
  api.fetchWeighIns.mockResolvedValue([timed('2026-11-17T06:30:00Z', 90.1)])

  const { result } = await ready()

  expect(result.current.weighIns).toEqual([
    { day: '2026-11-15', value: 91 },
    { day: '2026-11-17', value: 90.1 },
  ])
})

test('les jours repères : dernière balance, dernier tour de taille, premier jour et nombre de mesures', async () => {
  api.fetchMeasurements.mockResolvedValue([
    measure('2026-10-12', 93, 99),
    { measuredOn: '2026-11-16', weightKg: null, waistCm: 96, armCm: null, thighCm: null, chestCm: null },
    { measuredOn: '2026-11-17', weightKg: null, waistCm: null, armCm: 36, thighCm: null, chestCm: null },
  ])
  api.fetchWeighIns.mockResolvedValue([
    timed('2026-11-14T06:30:00Z', 91.4),
    timed('2026-11-16T07:00:00Z', 91, 'manuel'),
  ])

  const { result } = await ready()

  // Un an de pesées, depuis le jour du chargement.
  expect(api.fetchWeighIns).toHaveBeenCalledWith('2025-11-18')
  expect(result.current.lastScaleDay).toBe('2026-11-14')
  expect(result.current.lastWaistDay).toBe('2026-11-16')
  expect(result.current.waists).toEqual([
    { day: '2026-10-12', value: 99 },
    { day: '2026-11-16', value: 96 },
  ])
  expect(result.current.firstDay).toBe('2026-10-12')
  expect(result.current.count).toBe(5)
})

test('une pesée datée après le jour de l’app n’entre ni dans les séries ni dans les jours repères', async () => {
  // Le 19 à 0 h 01 à Paris, alors que l'app est encore au 18.
  api.fetchWeighIns.mockResolvedValue([
    timed('2026-11-18T06:10:00Z', 90),
    timed('2026-11-18T18:00:00Z', 91),
    timed('2026-11-18T23:01:00Z', 90.4),
  ])
  const { result } = await ready()

  expect(result.current.lastWeighIn).toEqual({ day: '2026-11-18', value: 90 })
  expect(result.current.evenings).toEqual([{ day: '2026-11-18', value: 91 }])
  expect(result.current.lastScaleDay).toBe('2026-11-18')
  expect(result.current.lastWeighInDay).toBe('2026-11-18')

  // Une saisie à 0 h 02 : enregistrée à son instant, sans entrer dans le jour de l'app.
  vi.setSystemTime(new Date('2026-11-18T23:02:00Z'))
  await act(() => result.current.save(entry(89.9, null)))

  expect(api.saveWeighIn).toHaveBeenCalledWith({ at: '2026-11-18T23:02:00.000Z', kg: 89.9 })
  expect(result.current.lastWeighIn).toEqual({ day: '2026-11-18', value: 90 })
  expect(result.current.weighIns.map((point) => point.day)).toEqual(['2026-11-18'])
})

test('une relecture partie avant un enregistrement n’efface pas la pesée affichée', async () => {
  const { result } = await ready()

  // Retour dans l'app sur un réseau lent : la relecture part, puis Brayan enregistre son poids.
  let answer: (rows: unknown[]) => void = () => {}
  api.fetchWeighIns.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)))
  act(() => result.current.reload())
  await waitFor(() => expect(api.fetchWeighIns).toHaveBeenCalledTimes(2))
  await act(() => result.current.save(entry(89, null)))
  expect(result.current.lastWeighIn).toEqual({ day: '2026-11-18', value: 89 })

  // La relecture répond avec l'état d'avant l'enregistrement.
  await act(async () => answer([]))
  await waitFor(() => expect(result.current.loading).toBe(false))

  expect(result.current.lastWeighIn).toEqual({ day: '2026-11-18', value: 89 })

  // La relecture suivante lit la base, qui a la pesée : pas de doublon.
  api.fetchWeighIns.mockResolvedValue([timed('2026-11-18T07:00:00.000Z', 89, 'manuel')])
  act(() => result.current.reload())
  await waitFor(() => expect(api.fetchWeighIns).toHaveBeenCalledTimes(3))
  await waitFor(() => expect(result.current.loading).toBe(false))
  expect(result.current.count).toBe(1)
  expect(result.current.lastWeighIn).toEqual({ day: '2026-11-18', value: 89 })
})

test('les pesées arrivées pendant que l’app dormait se relisent au retour au premier plan', async () => {
  await ready()
  expect(api.fetchWeighIns).toHaveBeenCalledTimes(1)

  act(() => {
    document.dispatchEvent(new Event('visibilitychange'))
  })

  await waitFor(() => expect(api.fetchWeighIns).toHaveBeenCalledTimes(2))
  expect(api.fetchMeasurements).toHaveBeenCalledTimes(2)
})

test('caché, l’écran ne relit pas les mesures au retour dans l’app ; affiché, il les relit', async () => {
  const { rerender, result } = renderHook(({ visible }) => useMeasurements(date, visible), {
    initialProps: { visible: false },
  })
  await waitFor(() => expect(result.current.loading).toBe(false))

  act(() => {
    document.dispatchEvent(new Event('visibilitychange'))
  })
  expect(api.fetchWeighIns).toHaveBeenCalledTimes(1)

  rerender({ visible: true })
  act(() => {
    document.dispatchEvent(new Event('visibilitychange'))
  })
  await waitFor(() => expect(api.fetchWeighIns).toHaveBeenCalledTimes(2))
})
