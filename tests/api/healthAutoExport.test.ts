// @vitest-environment node
import { expect, test } from 'vitest'
import { fromHealthAutoExport, haeDate, HAE_METRIC_NAMES } from '../../api/_lib/healthAutoExport'
import { metricsPayload, weighInsPayload, workoutsPayload } from './healthAutoExportFixtures'

const metricsOf = (...metrics: unknown[]) => ({ data: { metrics } })

test('les cumuls gardent la plus grande valeur du jour, les autres la moyenne', () => {
  expect(fromHealthAutoExport(metricsPayload)!.daily).toEqual(expect.arrayContaining([
    { day: '2026-11-27', metric: 'steps', value: 9120 },
    { day: '2026-11-28', metric: 'steps', value: 7015 },
    { day: '2026-11-28', metric: 'resting_hr', value: 57 },
    { day: '2026-11-28', metric: 'hrv', value: 47 },
  ]))
})

test('les mesures de la liste blanche donnent exactement cinq lignes', () => {
  expect(fromHealthAutoExport(metricsPayload)!.daily).toHaveLength(5)
})

test('une distance en mètres ou en miles est convertie en kilomètres', () => {
  const day = '2026-11-28 00:00:00 +0100'
  expect(fromHealthAutoExport(metricsPayload)!.daily).toContainEqual(
    { day: '2026-11-28', metric: 'distance_km', value: 5.4 })
  const miles = fromHealthAutoExport(metricsOf(
    { name: 'walking_running_distance', units: 'mi', data: [{ date: day, qty: 2 }] }))!
  expect(miles.daily).toEqual([{ day: '2026-11-28', metric: 'distance_km', value: 3.219 }])
})

test('une unité de distance inconnue est ignorée et signalée par nom', () => {
  const batch = fromHealthAutoExport(metricsOf(
    { name: 'walking_running_distance', units: 'ft', data: [{ date: '2026-11-28 00:00:00 +0100', qty: 900 }] }))!
  expect(batch.daily.filter((row) => row.metric === 'distance_km')).toEqual([])
  expect(batch.ignored).toContain('walking_running_distance (ft)')
})

test('calories et données médicales sont ignorées et signalées par nom', () => {
  expect(fromHealthAutoExport(metricsPayload)!.ignored).toEqual(['active_energy', 'blood_oxygen_saturation'])
})

test('les noms ignorés sont uniques et triés', () => {
  const entry = { date: '2026-11-28 00:00:00 +0100', qty: 1 }
  const batch = fromHealthAutoExport(metricsOf(
    { name: 'zinc', units: 'mg', data: [entry] },
    { name: 'active_energy', units: 'kcal', data: [entry] },
    { name: 'zinc', units: 'mg', data: [entry] }))!
  expect(batch.ignored).toEqual(['active_energy', 'zinc'])
})

test('les deux noms de la récupération cardio donnent hr_recovery', () => {
  expect(HAE_METRIC_NAMES.cardio_recovery).toBe('hr_recovery')
  expect(HAE_METRIC_NAMES.heart_rate_recovery_one_minute).toBe('hr_recovery')
})

test('une nuit est datée du jour du réveil', () => {
  expect(fromHealthAutoExport(metricsPayload)!.nights).toEqual([{
    night: '2026-11-29', asleepH: 6.75, deepH: 1.05, coreH: 3.9, remH: 1.8, awakeH: 0.4, inBedH: 7.3,
    sleepStart: '2026-11-28T23:52:00+01:00', sleepEnd: '2026-11-29T07:10:00+01:00',
  }])
})

test('une nuit au lit sans sommeil mesuré est ignorée', () => {
  const batch = fromHealthAutoExport(metricsOf({ name: 'sleep_analysis', units: 'hr', data: [{
    date: '2026-11-29 00:00:00 +0100', totalSleep: 0, inBed: 8.1,
    sleepStart: '2026-11-28 23:00:00 +0100', sleepEnd: '2026-11-29 07:00:00 +0100' }] }))!
  expect(batch.nights).toEqual([])
})

test('deux nuits de même date, une par source, donnent une seule nuit : la plus longue', () => {
  const night = (totalSleep: number, source: string) => ({
    date: '2026-11-29 00:00:00 +0100', totalSleep, source,
    sleepStart: '2026-11-28 23:30:00 +0100', sleepEnd: '2026-11-29 07:00:00 +0100' })
  const batch = fromHealthAutoExport(metricsOf({ name: 'sleep_analysis', units: 'hr', data: [
    night(5.2, 'iPhone'), night(6.75, 'Apple Watch') ] }))!
  expect(batch.nights).toHaveLength(1)
  expect(batch.nights[0]).toMatchObject({ night: '2026-11-29', asleepH: 6.75 })
})

test('un sommeil non résumé est signalé par nom', () => {
  const batch = fromHealthAutoExport(metricsOf({ name: 'sleep_analysis', units: 'hr', data: [
    { start: '2026-11-28 23:30:00 +0100', end: '2026-11-29 01:00:00 +0100', qty: 1.5, value: 'Core' },
    { start: '2026-11-29 01:00:00 +0100', end: '2026-11-29 02:00:00 +0100', qty: 1, value: 'Deep' } ] }))!
  expect(batch.nights).toEqual([])
  expect(batch.ignored.filter((name) => name === 'sleep_analysis (non résumé)')).toHaveLength(1)
})

test('un entraînement garde durée, fréquence cardiaque et distance, jamais ses calories', () => {
  const { workouts } = fromHealthAutoExport(workoutsPayload)!
  expect(workouts).toEqual([
    { externalId: 'A1B2-C3', kind: 'Outdoor Walk', startedAt: '2026-11-28T17:05:00+01:00',
      endedAt: '2026-11-28T17:52:00+01:00', durationS: 2820, avgHr: 112, maxHr: 131, distanceKm: 3.9 },
    { externalId: 'D4E5-F6', kind: 'Traditional Strength Training', startedAt: '2026-11-27T19:02:00+01:00',
      endedAt: '2026-11-27T19:55:00+01:00', durationS: 3180, avgHr: null, maxHr: null, distanceKm: null },
  ])
  expect(JSON.stringify(workouts)).not.toMatch(/energy|kcal|calor/i)
})

test('la fréquence cardiaque à plat et la distance en miles sont lues', () => {
  const batch = fromHealthAutoExport({ data: { workouts: [{
    id: 'X1', name: 'Running', start: '2026-11-28 10:00:00 +0100', end: '2026-11-28 10:30:00 +0100',
    duration: 1800, avgHeartRate: { qty: 150, units: 'count/min' }, maxHeartRate: { qty: 170, units: 'count/min' },
    distance: { qty: 2, units: 'mi' } }] } })!
  expect(batch.workouts[0]).toMatchObject({ avgHr: 150, maxHr: 170, distanceKm: 3.219 })
})

test('une date en heure d été garde son jour local', () => {
  expect(haeDate('2026-03-29 00:30:00 +0200')).toEqual({ day: '2026-03-29', iso: '2026-03-29T00:30:00+02:00' })
})

test('une date illisible vaut null', () => {
  expect(haeDate('hier soir')).toBeNull()
})

test('une valeur négative ou non numérique est ignorée', () => {
  const date = '2026-11-28 00:00:00 +0100'
  const batch = fromHealthAutoExport(metricsOf(
    { name: 'step_count', units: 'count', data: [{ date, qty: -5 }, { date, qty: 'abc' }] }))!
  expect(batch.daily).toEqual([])
})

test('un corps sans data n est pas un envoi Health Auto Export', () => {
  expect(fromHealthAutoExport({})).toBeNull()
  expect(fromHealthAutoExport(null)).toBeNull()
  expect(fromHealthAutoExport({ data: 3 })).toBeNull()
})

test('une durée d entraînement fractionnaire est arrondie à la seconde', () => {
  const payload = {
    data: {
      workouts: [
        { id: 'Z9', name: 'Outdoor Walk', start: '2026-11-28 17:05:00 +0100', end: '2026-11-28 17:52:00 +0100', duration: 2820.47 },
      ],
    },
  }
  expect(fromHealthAutoExport(payload)!.workouts[0].durationS).toBe(2820)
})

const sleepEntry = (extra: Record<string, unknown> = {}) => ({
  date: '2026-11-29 00:00:00 +0100',
  totalSleep: 7,
  sleepStart: '2026-11-28 23:30:00 +0100',
  sleepEnd: '2026-11-29 06:30:00 +0100',
  ...extra,
})

test('une nuit dont une durée dépasse 24 h est écartée', () => {
  for (const field of ['totalSleep', 'deep', 'core', 'rem', 'awake', 'inBed']) {
    const batch = fromHealthAutoExport(metricsOf(
      { name: 'sleep_analysis', units: 'hr', data: [sleepEntry({ [field]: 24.5 })] }))!
    expect(batch.nights, field).toEqual([])
  }
})

const workoutOf = (extra: Record<string, unknown> = {}) => ({
  id: 'W1',
  name: 'Outdoor Walk',
  start: '2026-11-28 17:05:00 +0100',
  end: '2026-11-28 17:52:00 +0100',
  duration: 2820,
  ...extra,
})

test('un entraînement dont la fin précède le début est écarté', () => {
  const batch = fromHealthAutoExport({ data: { workouts: [workoutOf({ end: '2026-11-28 16:00:00 +0100' })] } })!
  expect(batch.workouts).toEqual([])
})

test('deux entraînements de même identifiant : le dernier est gardé', () => {
  const batch = fromHealthAutoExport({
    data: { workouts: [workoutOf({ duration: 100 }), workoutOf({ duration: 200 })] },
  })!
  expect(batch.workouts).toHaveLength(1)
  expect(batch.workouts[0].durationS).toBe(200)
})

test('une unité de distance qui est une clé de prototype ne donne jamais NaN', () => {
  for (const units of ['constructor', 'toString', '__proto__']) {
    const metrics = fromHealthAutoExport(metricsOf(
      { name: 'walking_running_distance', units, data: [{ date: '2026-11-28 00:00:00 +0100', qty: 3 }] }))!
    expect(metrics.daily, units).toEqual([])
    const workout = fromHealthAutoExport({ data: { workouts: [workoutOf({ distance: { qty: 3, units } })] } })!
    expect(workout.workouts[0].distanceKm, units).toBeNull()
  }
})

test('une distance non finie donne null, jamais NaN', () => {
  const workout = fromHealthAutoExport({
    data: { workouts: [workoutOf({ distance: { qty: 1e308, units: 'mi' } })] },
  })!
  expect(workout.workouts[0].distanceKm).toBeNull()
})

test('les noms ignorés sont bornés à 50 noms de 80 caractères', () => {
  const entry = { date: '2026-11-28 00:00:00 +0100', qty: 1 }
  const many = Array.from({ length: 80 }, (_, i) => ({ name: `mesure_${String(i).padStart(3, '0')}${'x'.repeat(100)}`, data: [entry] }))
  const batch = fromHealthAutoExport(metricsOf(...many))!
  expect(batch.ignored).toHaveLength(50)
  expect(batch.ignored.every((name) => name.length <= 80)).toBe(true)
})

// Pesées horodatées (11/12/2026) : le poids arrive pesée par pesée, « Summarize Data » désactivé.
const weightOf = (units: unknown, ...data: unknown[]) => metricsOf({ name: 'weight_body_mass', units, data })

test('une pesée horodatée en kg devient une pesée à l’instant UTC, jamais une journée', () => {
  const batch = fromHealthAutoExport(weightOf('kg', { date: '2026-12-11 07:02:13 +0100', qty: 84.2 }))!
  expect(batch.weighIns).toEqual([{ measuredAt: '2026-12-11T06:02:13.000Z', weightKg: 84.2 }])
  expect(batch.daily).toEqual([])
  expect(batch.ignored).toEqual([])
})

test('body_mass est accepté comme weight_body_mass', () => {
  const batch = fromHealthAutoExport(metricsOf(
    { name: 'body_mass', units: 'kg', data: [{ date: '2026-12-11 07:02:13 +0100', qty: 84.2 }] }))!
  expect(batch.weighIns).toEqual([{ measuredAt: '2026-12-11T06:02:13.000Z', weightKg: 84.2 }])
  expect(batch.ignored).toEqual([])
})

test('des livres deviennent des kilos, au centième', () => {
  const batch = fromHealthAutoExport(weightOf('lb', { date: '2026-12-11 07:02:13 +0100', qty: 185.6 }))!
  expect(batch.weighIns).toEqual([{ measuredAt: '2026-12-11T06:02:13.000Z', weightKg: 84.19 }])
})

test('un poids résumé par jour (daté 00:00:00) est écarté et signalé', () => {
  const batch = fromHealthAutoExport(weightOf('kg', { date: '2026-12-10 00:00:00 +0100', qty: 84.6 }))!
  expect(batch.weighIns).toEqual([])
  expect(batch.ignored).toEqual(['weight_body_mass (résumé par jour)'])
})

test('une unité de poids inconnue est écartée et signalée', () => {
  const batch = fromHealthAutoExport(weightOf('st', { date: '2026-12-11 07:02:13 +0100', qty: 13 }))!
  expect(batch.weighIns).toEqual([])
  expect(batch.ignored).toEqual(['weight_body_mass (st)'])
})

test('une unité de poids qui est une clé de prototype ne donne jamais de pesée', () => {
  for (const units of ['constructor', 'toString', '__proto__', 'hasOwnProperty']) {
    const batch = fromHealthAutoExport(weightOf(units, { date: '2026-12-11 07:02:13 +0100', qty: 84.2 }))!
    expect(batch.weighIns).toEqual([])
    expect(batch.ignored).toEqual([`weight_body_mass (${units})`])
  }
})

test('un poids nul ou au-delà de 500 kg est sauté sans casser le reste de l’envoi', () => {
  const batch = fromHealthAutoExport(weightOf('kg',
    { date: '2026-12-11 07:00:00 +0100', qty: 0 },
    { date: '2026-12-11 07:01:00 +0100', qty: 500.01 },
    { date: '2026-12-11 07:02:00 +0100', qty: -84 },
    { date: '2026-12-11 07:03:00 +0100', qty: '84' },
    { date: '2026-12-11 07:04:00 +0100', qty: 500 },
    { date: '2026-12-11 07:05:00 +0100', qty: 84.2 }))!
  expect(batch.weighIns).toEqual([
    { measuredAt: '2026-12-11T06:04:00.000Z', weightKg: 500 },
    { measuredAt: '2026-12-11T06:05:00.000Z', weightKg: 84.2 },
  ])
})

test('la même pesée deux fois dans un envoi donne une seule ligne : la dernière l’emporte', () => {
  const batch = fromHealthAutoExport(weightOf('kg',
    { date: '2026-12-11 07:02:13 +0100', qty: 84.2 },
    { date: '2026-12-11 06:02:13 +0000', qty: 84.3 }))!
  expect(batch.weighIns).toEqual([{ measuredAt: '2026-12-11T06:02:13.000Z', weightKg: 84.3 }])
})

test('les pesées sont triées par instant, et le résumé du jour est écarté', () => {
  const batch = fromHealthAutoExport(weighInsPayload)!
  expect(batch.weighIns).toEqual([
    { measuredAt: '2026-12-11T06:02:13.000Z', weightKg: 84.2 },
    { measuredAt: '2026-12-11T18:40:00.000Z', weightKg: 85.1 },
  ])
  expect(batch.daily).toEqual([])
  expect(batch.ignored).toEqual(['weight_body_mass (résumé par jour)'])
})

test('un envoi sans pesée a une liste de pesées vide', () => {
  expect(fromHealthAutoExport(metricsPayload)!.weighIns).toEqual([])
  expect(fromHealthAutoExport(workoutsPayload)!.weighIns).toEqual([])
})
