// @vitest-environment node
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { supabaseHealthStore } from '../../api/_lib/healthStore'

// L'heure de fraîcheur des données de la montre (carte Pas d'Aujourd'hui, coach) est `updated_at`,
// que chaque envoi réécrit (11/12/2026) : ce que /api/health envoie à la base, au niveau du réseau.

const HEALTH_USER_ID = '7d0c2b8e-4a51-4f7e-9b1a-2f3c4d5e6f70'

const database = vi.fn(async (_input: string | URL | Request, _init?: RequestInit) => new Response(null, { status: 201 }))

beforeEach(() => {
  vi.stubEnv('VITE_SUPABASE_URL', 'http://supabase.test')
  vi.stubEnv('SUPABASE_SECRET_KEY', 'cle-secrete-de-test')
  vi.stubEnv('HEALTH_USER_ID', HEALTH_USER_ID)
  vi.useFakeTimers({ toFake: ['Date'] })
  database.mockClear()
  vi.stubGlobal('fetch', database)
})

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

/** Requêtes reçues par la base : méthode, adresse, préférences et corps JSON. */
function requests() {
  return database.mock.calls.map(([input, init]) => ({
    method: init?.method,
    url: new URL(input instanceof Request ? input.url : input),
    prefer: new Headers(init?.headers).get('prefer'),
    body: JSON.parse(String(init?.body)) as unknown,
  }))
}

test('un envoi écrit les mesures du jour par upsert, avec l’heure de sa réception', async () => {
  vi.setSystemTime(new Date('2026-12-11T13:05:00Z'))

  await supabaseHealthStore().upsertDaily([{ day: '2026-12-11', metric: 'steps', value: 4210 }])

  const [request] = requests()
  expect(request.method).toBe('POST')
  expect(request.url.pathname).toBe('/rest/v1/health_daily')
  // Une ligne par jour et par mesure : l'envoi suivant remplace la valeur partielle.
  expect(request.url.searchParams.get('on_conflict')).toBe('user_id,day,metric')
  expect(request.prefer).toContain('resolution=merge-duplicates')
  expect(request.body).toEqual([
    { user_id: HEALTH_USER_ID, day: '2026-12-11', metric: 'steps', value: 4210, updated_at: '2026-12-11T13:05:00.000Z' },
  ])
})

test('chaque envoi réécrit updated_at à l’heure de sa propre réception', async () => {
  vi.setSystemTime(new Date('2026-12-11T13:05:00Z'))
  await supabaseHealthStore().upsertDaily([{ day: '2026-12-11', metric: 'steps', value: 4210 }])
  vi.setSystemTime(new Date('2026-12-11T14:05:00Z'))
  await supabaseHealthStore().upsertDaily([{ day: '2026-12-11', metric: 'steps', value: 5630 }])

  expect(requests().map(({ body }) => body)).toEqual([
    [{ user_id: HEALTH_USER_ID, day: '2026-12-11', metric: 'steps', value: 4210, updated_at: '2026-12-11T13:05:00.000Z' }],
    [{ user_id: HEALTH_USER_ID, day: '2026-12-11', metric: 'steps', value: 5630, updated_at: '2026-12-11T14:05:00.000Z' }],
  ])
})

test('les pesées de la balance s’écrivent par upsert sur leur instant, source « sante »', async () => {
  await supabaseHealthStore().upsertWeighIns([
    { measuredAt: '2026-12-11T06:02:13.000Z', weightKg: 84.2 },
    { measuredAt: '2026-12-11T18:40:00.000Z', weightKg: 85.1 },
  ])

  const [request] = requests()
  expect(request.method).toBe('POST')
  expect(request.url.pathname).toBe('/rest/v1/weigh_ins')
  // Chaque envoi repasse sur la veille et le jour : la même pesée se met à jour, sans doublon.
  expect(request.url.searchParams.get('on_conflict')).toBe('user_id,measured_at')
  expect(request.prefer).toContain('resolution=merge-duplicates')
  expect(request.body).toEqual([
    { user_id: HEALTH_USER_ID, measured_at: '2026-12-11T06:02:13.000Z', weight_kg: 84.2, source: 'sante' },
    { user_id: HEALTH_USER_ID, measured_at: '2026-12-11T18:40:00.000Z', weight_kg: 85.1, source: 'sante' },
  ])
})

test('le journal des envois compte les pesées reçues', async () => {
  await supabaseHealthStore().recordSync({
    automation: 'Pesées',
    days: 0,
    nights: 0,
    workouts: 0,
    weighIns: 2,
    ignored: ['weight_body_mass (résumé par jour)'],
  })

  const [request] = requests()
  expect(request.url.pathname).toBe('/rest/v1/health_syncs')
  expect(request.body).toEqual({
    user_id: HEALTH_USER_ID,
    automation: 'Pesées',
    days: 0,
    nights: 0,
    workouts: 0,
    weigh_ins: 2,
    ignored: ['weight_body_mass (résumé par jour)'],
  })
})
