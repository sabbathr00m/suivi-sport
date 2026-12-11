// @vitest-environment node
import { beforeEach, expect, test, vi } from 'vitest'

// Le vrai client Supabase, branché sur un faux serveur local qui garde la méthode, l'adresse et le
// corps de chaque requête : seul le réseau est simulé (11/12/2026).
const server = vi.hoisted(() => {
  const tables: Record<string, Record<string, unknown>[]> = {}
  const calls: { method: string; url: URL; body: unknown }[] = []
  const failing = new Set<string>()

  async function fetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
    const url = new URL(input instanceof Request ? input.url : input)
    const method = init?.method ?? 'GET'
    calls.push({ method, url, body: init?.body === undefined ? undefined : JSON.parse(String(init.body)) })
    const table = url.pathname.split('/').at(-1) ?? ''
    if (failing.has(table)) {
      return Response.json({ message: 'Panne simulée', code: 'XX000', details: null, hint: null }, { status: 500 })
    }
    if (method !== 'GET') return new Response(null, { status: 201 })
    // Comme PostgREST : 1 000 lignes au plus, lues par `offset` et `limit` ; aucun filtre appliqué.
    const offset = Number(url.searchParams.get('offset') ?? 0)
    const limit = Math.min(Number(url.searchParams.get('limit') ?? 1000), 1000)
    return Response.json((tables[table] ?? []).slice(offset, offset + limit))
  }

  return { tables, calls, failing, fetch }
})

vi.mock('../../../src/lib/supabase', async () => {
  const { createClient } = await import('@supabase/supabase-js')
  return {
    supabase: createClient('http://supabase.test', 'cle-publique', {
      global: { fetch: server.fetch },
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    }),
  }
})

import {
  fetchMeasurements,
  fetchWeighIns,
  saveTapeMeasurement,
  saveWeighIn,
} from '../../../src/features/measurements/measurementsApi'

beforeEach(() => {
  for (const table of Object.keys(server.tables)) delete server.tables[table]
  server.calls.length = 0
  server.failing.clear()
})

const callsTo = (table: string) => server.calls.filter((call) => call.url.pathname === `/rest/v1/${table}`)

test('les mensurations saisies sans poids remplacent celles du jour, le poids hebdomadaire reste', async () => {
  server.tables.measurements = [
    { measured_on: '2026-11-16', weight_kg: 93, waist_cm: 102, arm_cm: 36, thigh_cm: null, chest_cm: null },
    { measured_on: '2026-11-23', weight_kg: 92.4, waist_cm: 101, arm_cm: 36.5, thigh_cm: 60, chest_cm: null },
  ]
  server.tables.tape_measurements = [
    { measured_on: '2026-11-23', waist_cm: 100.5, arm_cm: null, thigh_cm: null, chest_cm: null },
    { measured_on: '2026-12-07', waist_cm: 99, arm_cm: null, thigh_cm: null, chest_cm: 104 },
  ]

  expect(await fetchMeasurements()).toEqual([
    { measuredOn: '2026-11-16', weightKg: 93, waistCm: 102, armCm: 36, thighCm: null, chestCm: null },
    // Une nouvelle saisie remplace les quatre valeurs du jour, même laissées vides.
    { measuredOn: '2026-11-23', weightKg: 92.4, waistCm: 100.5, armCm: null, thighCm: null, chestCm: null },
    { measuredOn: '2026-12-07', weightKg: null, waistCm: 99, armCm: null, thighCm: null, chestCm: 104 },
  ])
})

test('les mesures ne se lisent pas si l’une des deux tables est en panne', async () => {
  server.failing.add('tape_measurements')
  await expect(fetchMeasurements()).rejects.toMatchObject({ message: 'Panne simulée' })

  server.failing.clear()
  server.failing.add('measurements')
  await expect(fetchMeasurements()).rejects.toMatchObject({ message: 'Panne simulée' })
})

test('les pesées se lisent depuis minuit à Paris, par pages de 1 000, avec leur jour et leur demi-journée', async () => {
  // 1 001 pesées : la dernière arrive par une seconde page.
  server.tables.weigh_ins = [
    ...Array.from({ length: 1000 }, () => ({
      measured_at: '2026-01-05T06:10:00+00:00',
      weight_kg: 95,
      source: 'sante',
    })),
    { measured_at: '2026-12-11T18:40:00+00:00', weight_kg: 85.1, source: 'manuel' },
  ]

  const weighIns = await fetchWeighIns('2025-12-11')

  expect(weighIns).toHaveLength(1001)
  expect(weighIns[0]).toEqual({ at: '2026-01-05T06:10:00.000Z', kg: 95, source: 'sante', day: '2026-01-05', slot: 'matin' })
  expect(weighIns[1000]).toEqual({
    at: '2026-12-11T18:40:00.000Z',
    kg: 85.1,
    source: 'manuel',
    day: '2026-12-11',
    slot: 'soir',
  })
  const reads = callsTo('weigh_ins')
  expect(reads).toHaveLength(2)
  expect(reads[0].url.searchParams.get('measured_at')).toBe('gte.2025-12-10T23:00:00.000Z')
  expect(reads[0].url.searchParams.get('order')).toBe('measured_at.asc')
  expect(reads.map((call) => call.url.searchParams.get('offset'))).toEqual(['0', '1000'])
})

test('une pesée saisie à la main s’écrit avec son instant, source « manuel »', async () => {
  await saveWeighIn({ at: '2026-12-11T06:45:00.000Z', kg: 84.3 })

  const [write] = callsTo('weigh_ins')
  expect(write.method).toBe('POST')
  expect(write.url.searchParams.get('on_conflict')).toBe('user_id,measured_at')
  expect(write.body).toEqual({ measured_at: '2026-12-11T06:45:00.000Z', weight_kg: 84.3, source: 'manuel' })
  // L'ancienne table n'est plus jamais écrite : l'app d'avant y lit un poids obligatoire.
  expect(callsTo('measurements')).toEqual([])
})

test('une saisie de mensurations envoie les quatre colonnes, une valeur vide valant null', async () => {
  await saveTapeMeasurement('2026-12-11', { waistCm: 91.5, armCm: null, thighCm: null, chestCm: null })

  const [write] = callsTo('tape_measurements')
  expect(write.method).toBe('POST')
  expect(write.url.searchParams.get('on_conflict')).toBe('user_id,measured_on')
  expect(write.body).toEqual({ measured_on: '2026-12-11', waist_cm: 91.5, arm_cm: null, thigh_cm: null, chest_cm: null })
})

test('une écriture refusée par la base remonte en erreur', async () => {
  server.failing.add('weigh_ins')
  server.failing.add('tape_measurements')

  await expect(saveWeighIn({ at: '2026-12-11T06:45:00.000Z', kg: 84.3 })).rejects.toMatchObject({
    message: 'Panne simulée',
  })
  await expect(
    saveTapeMeasurement('2026-12-11', { waistCm: 91.5, armCm: null, thighCm: null, chestCm: null }),
  ).rejects.toMatchObject({ message: 'Panne simulée' })
})
