// @vitest-environment node
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import type { DailyRow, SleepRow, WeighInSample, WorkoutRow } from '../../api/_lib/healthAutoExport'
import type { HealthStore, SyncRecord } from '../../api/_lib/healthStore'
import { metricsPayload, weighInsPayload, workoutsPayload } from './healthAutoExportFixtures'
import { post } from './fakeSupabaseAuth'

const stores = vi.hoisted(() => ({ supabaseHealthStore: vi.fn() }))
vi.mock('../../api/_lib/healthStore', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../api/_lib/healthStore')>()),
  supabaseHealthStore: () => stores.supabaseHealthStore(),
}))

import { inChunks } from '../../api/_lib/healthStore'
import { POST, tokenMatches } from '../../api/health'

const TOKEN = 'secret-de-test'
const auth = `Bearer ${TOKEN}`

/** Base en mémoire, indexée comme les clés uniques des tables. */
function memoryStore() {
  const daily = new Map<string, DailyRow>()
  const nights = new Map<string, SleepRow>()
  const workouts = new Map<string, WorkoutRow>()
  const weighIns = new Map<string, WeighInSample>()
  const syncs: SyncRecord[] = []
  const store: HealthStore = {
    upsertDaily: vi.fn(async (rows) => {
      for (const row of rows) daily.set(`${row.day}|${row.metric}`, row)
    }),
    upsertNights: vi.fn(async (rows) => {
      for (const row of rows) nights.set(row.night, row)
    }),
    upsertWorkouts: vi.fn(async (rows) => {
      for (const row of rows) workouts.set(row.externalId, row)
    }),
    upsertWeighIns: vi.fn(async (rows) => {
      for (const row of rows) weighIns.set(row.measuredAt, row)
    }),
    recordSync: vi.fn(async (sync) => {
      syncs.push(sync)
    }),
  }
  return { store, daily, nights, workouts, weighIns, syncs }
}

function spyLogs() {
  return (['log', 'info', 'warn', 'error'] as const).map((level) => vi.spyOn(console, level).mockImplementation(() => {}))
}

beforeEach(() => {
  vi.stubEnv('HEALTH_INGEST_TOKEN', TOKEN)
  stores.supabaseHealthStore.mockReset()
})

afterEach(() => {
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

test('/api/health répond 401 sans jeton, sans créer de store', async () => {
  const response = await POST(post('/api/health', metricsPayload))
  expect(response.status).toBe(401)
  expect(stores.supabaseHealthStore).not.toHaveBeenCalled()
})

test('/api/health répond 401 avec un mauvais jeton, de même longueur ou non', async () => {
  for (const wrong of ['Bearer secret-de-tesT', 'Bearer court', 'Bearer ', 'Basic secret-de-test', TOKEN]) {
    const response = await POST(post('/api/health', metricsPayload, wrong))
    expect(response.status).toBe(401)
  }
  expect(stores.supabaseHealthStore).not.toHaveBeenCalled()
})

test('/api/health refuse tout quand HEALTH_INGEST_TOKEN manque', async () => {
  const [, , , error] = spyLogs()
  for (const value of [undefined, '', '  ']) {
    if (value === undefined) vi.stubEnv('HEALTH_INGEST_TOKEN', undefined as unknown as string)
    else vi.stubEnv('HEALTH_INGEST_TOKEN', value)
    const response = await POST(post('/api/health', metricsPayload, 'Bearer '))
    expect(response.status).toBe(401)
    expect(await POST(post('/api/health', metricsPayload, auth)).then((r) => r.status)).toBe(401)
  }
  expect(error).toHaveBeenCalled()
  expect(stores.supabaseHealthStore).not.toHaveBeenCalled()
})

test('un jeton collé avec un espace ou un retour à la ligne reste reconnu', async () => {
  vi.stubEnv('HEALTH_INGEST_TOKEN', 'secret-de-test\n')
  const { store } = memoryStore()
  stores.supabaseHealthStore.mockReturnValue(store)
  const response = await POST(post('/api/health', metricsPayload, 'Bearer  secret-de-test '))
  expect(response.status).toBe(200)
})

test('tokenMatches compare sans tenir compte des espaces de bord', () => {
  expect(tokenMatches('Bearer abc', 'abc')).toBe(true)
  expect(tokenMatches('bearer abc', ' abc ')).toBe(true)
  expect(tokenMatches('Bearer abd', 'abc')).toBe(false)
  expect(tokenMatches(null, 'abc')).toBe(false)
  expect(tokenMatches('Bearer abc', undefined)).toBe(false)
  expect(tokenMatches('Bearer ', '')).toBe(false)
})

test('un corps qui n est pas un envoi Health Auto Export répond 400', async () => {
  const { store } = memoryStore()
  stores.supabaseHealthStore.mockReturnValue(store)

  expect((await POST(post('/api/health', { foo: 1 }, auth))).status).toBe(400)

  const unreadable = new Request('http://localhost/api/health', {
    method: 'POST',
    headers: { authorization: auth },
    body: '{pas du json',
  })
  expect((await POST(unreadable)).status).toBe(400)
  expect(store.upsertDaily).not.toHaveBeenCalled()
})

test('un envoi valide est traduit, écrit et journalisé', async () => {
  const { store, daily, nights, syncs } = memoryStore()
  stores.supabaseHealthStore.mockReturnValue(store)
  const request = post('/api/health', metricsPayload, auth)
  request.headers.set('automation-name', 'Mesures')

  const response = await POST(request)
  expect(response.status).toBe(200)
  expect(await response.json()).toEqual({
    received: { days: 5, nights: 1, workouts: 0, weighIns: 0 },
    ignored: ['active_energy', 'blood_oxygen_saturation'],
  })
  expect(daily.size).toBe(5)
  expect(nights.size).toBe(1)
  expect(store.upsertWeighIns).not.toHaveBeenCalled()
  expect(syncs).toEqual([
    {
      automation: 'Mesures',
      days: 5,
      nights: 1,
      workouts: 0,
      weighIns: 0,
      ignored: ['active_energy', 'blood_oxygen_saturation'],
    },
  ])
})

test('un envoi d entraînements est écrit', async () => {
  const { store, workouts, syncs } = memoryStore()
  stores.supabaseHealthStore.mockReturnValue(store)
  const response = await POST(post('/api/health', workoutsPayload, auth))
  expect(response.status).toBe(200)
  expect(workouts.size).toBe(2)
  expect(syncs[0]).toMatchObject({ automation: null, workouts: 2 })
})

test('une journée en cours envoyée toutes les heures remplace la précédente, et la veille renvoyée ne change pas', async () => {
  const { store, daily, syncs } = memoryStore()
  stores.supabaseHealthStore.mockReturnValue(store)
  // « Mesures du jour », plage Default : la veille entière et aujourd'hui jusqu'à l'envoi (11/12/2026).
  const send = (stepsToday: number) => {
    const entries = [
      { date: '2026-12-10 00:00:00 +0100', qty: 9120 },
      { date: '2026-12-11 00:00:00 +0100', qty: stepsToday },
    ]
    const request = post('/api/health', { data: { metrics: [{ name: 'step_count', units: 'count', data: entries }] } }, auth)
    request.headers.set('automation-name', 'Mesures du jour')
    return POST(request)
  }

  expect((await send(4210)).status).toBe(200)
  expect(daily.get('2026-12-11|steps')?.value).toBe(4210)
  expect((await send(5630)).status).toBe(200)

  expect(daily.get('2026-12-11|steps')?.value).toBe(5630)
  expect(daily.get('2026-12-10|steps')?.value).toBe(9120)
  expect(syncs).toEqual([
    { automation: 'Mesures du jour', days: 2, nights: 0, workouts: 0, weighIns: 0, ignored: [] },
    { automation: 'Mesures du jour', days: 2, nights: 0, workouts: 0, weighIns: 0, ignored: [] },
  ])
})

test('un envoi de pesées est écrit et compté, sans compter comme une journée', async () => {
  const { store, weighIns, syncs } = memoryStore()
  stores.supabaseHealthStore.mockReturnValue(store)
  const request = post('/api/health', weighInsPayload, auth)
  request.headers.set('automation-name', 'Pesées')

  const response = await POST(request)

  expect(response.status).toBe(200)
  expect(await response.json()).toEqual({
    received: { days: 0, nights: 0, workouts: 0, weighIns: 2 },
    ignored: ['weight_body_mass (résumé par jour)'],
  })
  expect(store.upsertWeighIns).toHaveBeenCalledTimes(1)
  expect(store.upsertDaily).not.toHaveBeenCalled()
  expect([...weighIns.values()]).toEqual([
    { measuredAt: '2026-12-11T06:02:13.000Z', weightKg: 84.2 },
    { measuredAt: '2026-12-11T18:40:00.000Z', weightKg: 85.1 },
  ])
  // days = 0 : un envoi de pesées seules ne compte pas comme synchronisation de la montre.
  expect(syncs).toEqual([
    { automation: 'Pesées', days: 0, nights: 0, workouts: 0, weighIns: 2, ignored: ['weight_body_mass (résumé par jour)'] },
  ])
})

test('aucune pesée n’apparaît dans les journaux, seulement leur nombre', async () => {
  const logs = spyLogs()
  const { store } = memoryStore()
  stores.supabaseHealthStore.mockReturnValue(store)

  expect((await POST(post('/api/health', weighInsPayload, auth))).status).toBe(200)

  const printed = JSON.stringify(logs.flatMap((spy) => spy.mock.calls))
  for (const value of ['84.2', '84,2', '85.1', '85,1', '84.6', '84,6']) expect(printed).not.toContain(value)
  expect(logs[1]).toHaveBeenCalledWith('Envoi santé reçu', expect.objectContaining({ weighIns: 2 }))
})

test('une écriture de pesées en échec répond 502 et ne journalise que le code', async () => {
  const logs = spyLogs()
  const { store, syncs } = memoryStore()
  store.upsertWeighIns = vi.fn().mockRejectedValue({ code: '23514', message: 'Failing row contains (… 84.2 …)' })
  stores.supabaseHealthStore.mockReturnValue(store)

  const response = await POST(post('/api/health', weighInsPayload, auth))

  expect(response.status).toBe(502)
  expect(syncs).toEqual([])
  expect(logs[3]).toHaveBeenCalledWith('Réception santé en échec', { code: '23514' })
  expect(JSON.stringify(logs.flatMap((spy) => spy.mock.calls))).not.toContain('84.2')
})

test('recevoir deux fois le même envoi laisse la base identique', async () => {
  const { store, daily, nights, workouts, syncs } = memoryStore()
  stores.supabaseHealthStore.mockReturnValue(store)

  await POST(post('/api/health', metricsPayload, auth))
  const snapshot = JSON.stringify([...daily, ...nights, ...workouts])
  await POST(post('/api/health', metricsPayload, auth))

  expect(JSON.stringify([...daily, ...nights, ...workouts])).toBe(snapshot)
  expect(daily.size).toBe(5)
  expect(syncs).toHaveLength(2)
})

test('aucune valeur mesurée n apparaît dans les journaux', async () => {
  const logs = spyLogs()
  const { store } = memoryStore()
  store.upsertDaily = vi.fn().mockRejectedValue({ code: '23514', message: 'Failing row contains (… 9120 …)' })
  stores.supabaseHealthStore.mockReturnValue(store)

  const failed = await POST(post('/api/health', metricsPayload, auth))
  expect(failed.status).toBe(502)

  const working = memoryStore()
  stores.supabaseHealthStore.mockReturnValue(working.store)
  expect((await POST(post('/api/health', metricsPayload, auth))).status).toBe(200)

  const printed = JSON.stringify(logs.flatMap((spy) => spy.mock.calls))
  expect(printed).not.toContain('9120')
  expect(printed).not.toContain('6.75')
  expect(logs[3]).toHaveBeenCalledWith('Réception santé en échec', { code: '23514' })
})

test('une écriture en échec répond 502 sans détail', async () => {
  spyLogs()
  const { store } = memoryStore()
  store.upsertNights = vi.fn().mockRejectedValue(new Error('boom'))
  stores.supabaseHealthStore.mockReturnValue(store)

  const response = await POST(post('/api/health', metricsPayload, auth))
  expect(response.status).toBe(502)
  expect(await response.json()).toEqual({ error: 'Réception indisponible pour le moment.' })
})

test('une variable manquante côté base répond 502', async () => {
  spyLogs()
  stores.supabaseHealthStore.mockImplementation(() => {
    throw new Error('HEALTH_USER_ID manquante')
  })
  expect((await POST(post('/api/health', metricsPayload, auth))).status).toBe(502)
})

test('inChunks découpe 1201 lignes en lots de 500, 500 et 201', () => {
  const rows = Array.from({ length: 1201 }, (_, index) => index)
  expect(inChunks(rows).map((chunk) => chunk.length)).toEqual([500, 500, 201])
  expect(inChunks([])).toEqual([])
})

test('la liste des mesures ignorées renvoyée est bornée', async () => {
  const { store, syncs } = memoryStore()
  stores.supabaseHealthStore.mockReturnValue(store)
  const entry = { date: '2026-11-28 00:00:00 +0100', qty: 1 }
  const metrics = Array.from({ length: 80 }, (_, i) => ({ name: `mesure_${i}${'x'.repeat(100)}`, data: [entry] }))

  const response = await POST(post('/api/health', { data: { metrics } }, auth))

  const body = (await response.json()) as { ignored: string[] }
  expect(body.ignored).toHaveLength(50)
  expect(body.ignored.every((name) => name.length <= 80)).toBe(true)
  expect(syncs[0].ignored).toHaveLength(50)
})
