// @vitest-environment node
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

// Le vrai client Supabase, branché sur un faux serveur : seul le réseau est simulé.
vi.mock('../../../src/lib/supabase', async () => ({
  supabase: (await import('../fakePostgrest')).backend.client,
}))

import { clearHealthCache, fetchHealth, HEALTH_VIEW_DAYS } from '../../../src/features/health/healthApi'
import { HEALTH_METRICS } from '../../../src/lib/domain/healthMetrics'
import { addDays } from '../../../src/lib/domain/week'
import { backend } from '../fakePostgrest'

beforeEach(() => {
  Object.assign(backend.tables, { health_daily: [], health_sleep: [], health_syncs: [] })
  backend.requests.length = 0
  backend.failing.clear()
  clearHealthCache()
})

afterEach(() => {
  vi.useRealTimers()
})

const sleepReads = () => backend.requests.filter((url) => url.pathname.endsWith('/health_sleep')).length

test('Aujourd’hui, Parcourir et un détail ouverts ensemble ne lisent la montre qu’une fois', async () => {
  await Promise.all([fetchHealth('2026-11-29'), fetchHealth('2026-11-29'), fetchHealth('2026-11-29')])

  expect(sleepReads()).toBe(1)
})

test('une lecture récente est reprise, une lecture ratée ne l’est pas', async () => {
  backend.failing.add('health_sleep')
  await expect(fetchHealth('2026-11-29')).rejects.toMatchObject({ message: 'Panne simulée' })
  backend.failing.clear()

  await fetchHealth('2026-11-29')
  await fetchHealth('2026-11-29')

  expect(sleepReads()).toBe(2)
})

test('passé une minute, la montre est relue', async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-11-29T09:00:00Z'))
  await fetchHealth('2026-11-29')

  vi.setSystemTime(new Date('2026-11-29T09:01:01Z'))
  await fetchHealth('2026-11-29')

  expect(sleepReads()).toBe(2)
})

test('une relecture demandée va toujours chercher les données fraîches', async () => {
  await fetchHealth('2026-11-29')
  await fetchHealth('2026-11-29', { fresh: true })

  expect(sleepReads()).toBe(2)
})

test('lit les nuits avec leurs phases et la dernière synchronisation', async () => {
  backend.tables.health_sleep = [
    {
      night: '2026-11-30',
      asleep_h: 6.67,
      deep_h: 1.07,
      core_h: 4.03,
      rem_h: 1.37,
      awake_h: 0.2,
      sleep_start: '2026-11-29T22:40:00Z',
      sleep_end: '2026-11-30T05:50:00Z',
    },
  ]
  backend.tables.health_syncs = [{ received_at: '2026-11-30T07:12:00+00:00', days: 3 }]

  const data = await fetchHealth('2026-11-30')

  expect(data.nights[0]).toEqual({
    night: '2026-11-30',
    asleepH: 6.67,
    deepH: 1.07,
    coreH: 4.03,
    remH: 1.37,
    awakeH: 0.2,
    start: '2026-11-29T22:40:00Z',
    end: '2026-11-30T05:50:00Z',
  })
  expect(data.lastSyncAt).toBe('2026-11-30T07:12:00.000Z')
})

test('une nuit sans phases garde des phases inconnues', async () => {
  backend.tables.health_sleep = [
    {
      night: '2026-11-30',
      asleep_h: 7,
      deep_h: null,
      core_h: null,
      rem_h: null,
      awake_h: null,
      sleep_start: null,
      sleep_end: null,
    },
  ]

  const { nights } = await fetchHealth('2026-11-30')

  expect(nights).toEqual([
    { night: '2026-11-30', asleepH: 7, deepH: null, coreH: null, remH: null, awakeH: null, start: null, end: null },
  ])
})

test('écarte une mesure hors liste blanche', async () => {
  backend.tables.health_daily = [
    { day: '2026-11-30', metric: 'steps', value: 5250 },
    { day: '2026-11-30', metric: 'active_energy', value: 420 },
  ]

  const { daily } = await fetchHealth('2026-11-30')

  expect(daily).toEqual([{ day: '2026-11-30', metric: 'steps', value: 5250 }])
})

test('sans synchronisation, lastSyncAt est nul', async () => {
  expect((await fetchHealth('2026-11-30')).lastSyncAt).toBeNull()
})

// « Mesures du jour » envoie la journée en cours toutes les heures (11/12/2026) : l'heure de
// réception de ses pas la date. Indexée par jour, elle reste juste quand l'écran passe minuit.
test('l’heure de réception des pas d’hier et d’aujourd’hui est lue, par jour', async () => {
  backend.tables.health_daily = [
    // Hier, renvoyé ce matin par « Mesures » ; aujourd'hui, envoyé à 14 h 05 par « Mesures du jour ».
    { day: '2026-11-29', metric: 'steps', value: 9120, updated_at: '2026-11-30T05:40:00+00:00' },
    { day: '2026-11-30', metric: 'steps', value: 4210, updated_at: '2026-11-30T13:05:00.123456+00:00' },
  ]

  const { stepsReceivedAt } = await fetchHealth('2026-11-30')

  expect(stepsReceivedAt).toEqual({
    '2026-11-29': '2026-11-30T05:40:00.000Z',
    '2026-11-30': '2026-11-30T13:05:00.123Z',
  })
  const read = backend.requests.find((url) => url.searchParams.get('select') === 'day,updated_at')
  expect(read?.pathname).toBe('/rest/v1/health_daily')
  expect(read?.searchParams.get('metric')).toBe('eq.steps')
  expect(read?.searchParams.getAll('day')).toEqual(['gte.2026-11-29', 'lte.2026-11-30'])
})

test('sans pas reçus ces deux jours, aucune heure', async () => {
  expect((await fetchHealth('2026-11-30')).stepsReceivedAt).toEqual({})
})

test('seule une synchronisation qui a apporté des mesures compte', async () => {
  await fetchHealth('2026-11-30')

  const syncs = backend.requests.find((url) => url.pathname.endsWith('/health_syncs'))
  expect(syncs?.searchParams.get('days')).toBe('gt.0')
})

test('lit depuis 183 jours', async () => {
  expect(HEALTH_VIEW_DAYS).toBe(183)

  await fetchHealth('2026-11-29')

  expect(backend.requests.some((url) => url.searchParams.get('day') === 'gte.2026-05-30')).toBe(true)
  expect(backend.requests.some((url) => url.searchParams.get('night') === 'gte.2026-05-30')).toBe(true)
})

test('au-delà de 1000 mesures, toutes sont lues', async () => {
  // Neuf mesures par jour pendant six mois dépassent les 1000 lignes d'une réponse.
  backend.tables.health_daily = Array.from({ length: 1200 }, (_, index) => ({
    day: addDays('2026-05-30', Math.floor(index / HEALTH_METRICS.length)),
    metric: HEALTH_METRICS[index % HEALTH_METRICS.length],
    value: index,
  }))

  const { daily } = await fetchHealth('2026-11-29')

  expect(daily).toHaveLength(1200)
  expect(daily.at(-1)?.value).toBe(1199)
})

test('une erreur de lecture est levée', async () => {
  backend.failing.add('health_sleep')

  await expect(fetchHealth('2026-11-30')).rejects.toMatchObject({ message: 'Panne simulée' })
})
