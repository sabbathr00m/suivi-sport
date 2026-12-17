// @vitest-environment node
import { beforeEach, expect, test } from 'vitest'
import { coachStoreFrom } from '../../api/_lib/coachStore'
import { fakeDatabase } from './fakeDatabase'

const TODAY = '2026-12-02'

/** Faux PostgREST : les filtres ne sont pas appliqués, chaque table ne contient que ce qui y répond. */
const backend = fakeDatabase()
const seed = backend.seed

const profile = {
  height_cm: 180,
  protein_target_g: 120,
  weekly_loss_target_kg: 0.5,
  quick_meals: [{ label: 'Skyr', grams: 20 }, { label: 'Sans grammes' }],
}

beforeEach(() => seed({ profile: [profile] }))

const load = () => coachStoreFrom(backend.client).loadSnapshot(TODAY)

test('le profil et ses repas récurrents sont lus, en écartant un repas mal formé', async () => {
  const snapshot = await load()

  expect(snapshot.today).toBe(TODAY)
  expect(snapshot.profile).toEqual({
    heightCm: 180,
    proteinTargetG: 120,
    weeklyLossTargetKg: 0.5,
    quickMeals: [{ label: 'Skyr', grams: 20 }],
  })
})

// Programme maison (lot 2, 17/12/2026) : le matériel et les charges de l'haltère sont dans le profil.
test('le matériel de Brayan et les charges de son haltère sont lus avec le profil, triés', async () => {
  seed({
    profile: [{ ...profile, dumbbell_loads: [6, 2, 4, 4], available_equipment: ['Haltère', 'Poids du corps'] }],
  })

  const snapshot = await load()

  expect(snapshot.equipment).toEqual({ available: ['Haltère', 'Poids du corps'], dumbbellLoads: [2, 4, 6] })
  const read = backend.requests.find((url) => url.pathname.endsWith('/profile'))
  expect(read?.searchParams.get('select')).toContain('dumbbell_loads')
  expect(read?.searchParams.get('select')).toContain('available_equipment')
})

test('sans matériel renseigné, tout reste permis et l’haltère n’a pas de charges connues', async () => {
  seed({ profile: [{ ...profile, dumbbell_loads: [], available_equipment: null }] })

  expect((await load()).equipment).toEqual({ available: null, dumbbellLoads: [] })
})

test('les journées de protéines gardent leurs repas, leur cible et leur écart', async () => {
  seed({
    profile: [profile],
    nutrition_days: [
      { day: '2026-11-30', protein_g: 130, target_met: true, deviation_declared: false, entries: [] },
      {
        day: TODAY,
        protein_g: 65,
        target_met: false,
        deviation_declared: true,
        entries: [{ label: 'Poulet', grams: 45 }, 'pas un repas'],
      },
    ],
  })

  const { nutrition } = await load()

  expect(nutrition).toEqual([
    { day: '2026-11-30', proteinG: 130, targetMet: true, deviation: false, entries: [] },
    { day: TODAY, proteinG: 65, targetMet: false, deviation: true, entries: [{ label: 'Poulet', grams: 45 }] },
  ])
})

test('l’heure d’un repas du jour est lue ; une heure mal formée est écartée, pas le repas ; un repas récurrent n’en a pas', async () => {
  seed({
    profile: [{ ...profile, quick_meals: [{ label: 'Skyr', grams: 20, time: '08:15' }] }],
    nutrition_days: [
      {
        day: TODAY,
        protein_g: 65,
        target_met: false,
        deviation_declared: false,
        entries: [
          { label: 'Poulet', grams: 45, time: '12:30' },
          { label: 'Skyr', grams: 20, time: 'midi' },
        ],
      },
    ],
  })

  const snapshot = await load()

  // Strictement : un repas sans heure connue n'a pas de clé `time` (heure des repas, 11/12/2026).
  expect(snapshot.nutrition[0].entries).toStrictEqual([
    { label: 'Poulet', grams: 45, time: '12:30' },
    { label: 'Skyr', grams: 20 },
  ])
  expect(snapshot.profile.quickMeals).toStrictEqual([{ label: 'Skyr', grams: 20 }])
})

test('les pesées et les séances partent de la plus récente', async () => {
  seed({
    profile: [profile],
    measurements: [
      { measured_on: '2026-11-23', weight_kg: 93, waist_cm: 102 },
      { measured_on: '2026-11-30', weight_kg: 92.4, waist_cm: 101 },
    ],
    sessions: [
      { session_date: '2026-11-27', status: 'partial', program_days: { name: 'Haut du corps B' } },
      { session_date: '2026-11-30', status: 'done', program_days: { name: 'Bas du corps A' } },
    ],
  })

  const { morningWeights, eveningWeights, waists, sessions, firstSessionDay } = await load()

  // Les pesées hebdomadaires d'avant le 11/12/2026, sans heure, comptent comme pesées du matin.
  expect(morningWeights).toEqual([
    { day: '2026-11-30', kg: 92.4 },
    { day: '2026-11-23', kg: 93 },
  ])
  expect(eveningWeights).toEqual([])
  expect(waists).toEqual([
    { day: '2026-11-30', cm: 101 },
    { day: '2026-11-23', cm: 102 },
  ])
  expect(sessions).toEqual([
    { day: '2026-11-30', name: 'Bas du corps A', status: 'done' },
    { day: '2026-11-27', name: 'Haut du corps B', status: 'partial' },
  ])
  // La première séance de programme fixe la semaine du programme, donc l'objectif de séances.
  expect(firstSessionDay).toBe('2026-11-27')
})

// Deux pesées par jour depuis le 11/12/2026 : la balance par Apple Santé, ou une saisie à la main.
test('pesées horodatées : le matin fait foi, une saisie à la main l’emportant ; les soirs remontent 7 jours', async () => {
  seed({
    profile: [profile],
    measurements: [{ measured_on: '2026-11-23', weight_kg: 93, waist_cm: 102 }],
    weigh_ins: [
      // Mercredi 2 : la balance à 7 h 10, puis une saisie à la main à 9 h.
      { measured_at: '2026-12-02T06:10:00+00:00', weight_kg: 91.9, source: 'sante' },
      { measured_at: '2026-12-02T08:00:00+00:00', weight_kg: 91.7, source: 'manuel' },
      // Mardi 1er : la première pesée de la balance avant midi fait foi ; puis le soir.
      { measured_at: '2026-12-01T06:05:00+00:00', weight_kg: 92, source: 'sante' },
      { measured_at: '2026-12-01T07:30:00+00:00', weight_kg: 92.6, source: 'sante' },
      { measured_at: '2026-12-01T19:40:00+00:00', weight_kg: 93.1, source: 'sante' },
      { measured_at: '2026-11-26T19:00:00+00:00', weight_kg: 93.3, source: 'sante' },
      // Mardi 24 novembre au soir : plus de 7 jours avant.
      { measured_at: '2026-11-24T19:00:00+00:00', weight_kg: 93.4, source: 'sante' },
    ],
  })

  const { morningWeights, eveningWeights } = await load()

  expect(morningWeights).toEqual([
    { day: '2026-12-02', kg: 91.7 },
    { day: '2026-12-01', kg: 92 },
    { day: '2026-11-23', kg: 93 },
  ])
  expect(eveningWeights).toEqual([
    { day: '2026-12-01', kg: 93.1 },
    { day: '2026-11-26', kg: 93.3 },
  ])
})

test('les pesées et les tours de taille sont lus sur les 6 dernières semaines, les plus récents d’abord', async () => {
  await load()

  const find = (table: string) => backend.requests.find((url) => url.pathname.endsWith(`/${table}`))
  // Minuit à Paris le 21 octobre (heure d'été), puis le 3 décembre (heure d'hiver).
  expect(find('weigh_ins')?.searchParams.getAll('measured_at')).toEqual([
    'gte.2026-10-20T22:00:00.000Z',
    'lt.2026-12-02T23:00:00.000Z',
  ])
  expect(find('weigh_ins')?.searchParams.get('order')).toBe('measured_at.desc')
  for (const table of ['measurements', 'tape_measurements']) {
    expect(find(table)?.searchParams.getAll('measured_on')).toEqual(['gte.2026-10-21', `lte.${TODAY}`])
    expect(find(table)?.searchParams.get('order')).toBe('measured_on.desc')
  }
})

test('un tour de taille saisi sans poids passe avant celui de la pesée hebdomadaire du même jour', async () => {
  seed({
    profile: [profile],
    measurements: [
      { measured_on: '2026-11-30', weight_kg: 92.4, waist_cm: 101 },
      { measured_on: '2026-11-23', weight_kg: 93, waist_cm: 102 },
      { measured_on: '2026-11-16', weight_kg: 93.4, waist_cm: 102.5 },
    ],
    tape_measurements: [
      { measured_on: '2026-12-01', waist_cm: 100 },
      { measured_on: '2026-11-30', waist_cm: 100.5 },
      // Des mensurations sans tour de taille remplacent celles du jour, comme dans l'app.
      { measured_on: '2026-11-23', waist_cm: null },
    ],
  })

  const { waists, morningWeights } = await load()

  expect(waists).toEqual([
    { day: '2026-12-01', cm: 100 },
    { day: '2026-11-30', cm: 100.5 },
    { day: '2026-11-16', cm: 102.5 },
  ])
  // Le poids hebdomadaire de ces jours reste.
  expect(morningWeights).toEqual([
    { day: '2026-11-30', kg: 92.4 },
    { day: '2026-11-23', kg: 93 },
    { day: '2026-11-16', kg: 93.4 },
  ])
})

test.each(['weigh_ins', 'tape_measurements'])('une panne de %s est levée', async (table) => {
  backend.failing.add(table)

  await expect(load()).rejects.toMatchObject({ message: 'Panne simulée' })
})

test('le programme actif donne ses séances dans l ordre, et la charge la plus lourde de la dernière séance de chaque exercice', async () => {
  seed({
    profile: [profile],
    // La version active vient avec ses séances : un aller-retour de moins vers la base.
    program_days: [
      {
        name: 'Haut du corps A',
        weekday: 2,
        program_versions: { created_at: '2026-11-29T08:00:00Z', is_active: true },
        program_exercises: [
          { position: 1, target_sets: 3, target_reps_min: 8, target_reps_max: 10, exercise_id: 'dc', exercises: { name: 'Développé couché', tracks_load: true, unit: 'reps' } },
        ],
      },
      {
        name: 'Bas du corps A',
        weekday: 1,
        program_versions: { created_at: '2026-11-29T08:00:00Z', is_active: true },
        program_exercises: [
          { position: 2, target_sets: 3, target_reps_min: 30, target_reps_max: 45, exercise_id: 'gainage', exercises: { name: 'Gainage', tracks_load: false, unit: 'seconds' } },
          { position: 1, target_sets: 3, target_reps_min: 8, target_reps_max: 10, exercise_id: 'presse', exercises: { name: 'Presse à cuisses', tracks_load: true, unit: 'reps' } },
        ],
      },
    ],
    session_sets: [
      // Séance du jour comprise : en séance, la dernière charge est celle qu'il vient de soulever.
      { exercise_id: 'presse', load_kg: 42.5, reps: 8, set_number: 2, performed_at: '2026-12-02T18:20:00Z', sessions: { session_date: TODAY }, exercises: { name: 'Presse à cuisses', unit: 'reps' } },
      { exercise_id: 'presse', load_kg: 40, reps: 10, set_number: 1, performed_at: '2026-12-02T18:15:00Z', sessions: { session_date: TODAY }, exercises: { name: 'Presse à cuisses', unit: 'reps' } },
      { exercise_id: 'presse', load_kg: 45, reps: 6, set_number: 1, performed_at: '2026-11-27T18:15:00Z', sessions: { session_date: '2026-11-27' }, exercises: { name: 'Presse à cuisses', unit: 'reps' } },
    ],
  })

  const { program } = await load()

  expect(program).toEqual({
    since: '2026-11-29',
    days: [
      {
        name: 'Bas du corps A',
        exercises: [
          { name: 'Presse à cuisses', sets: 3, repsMin: 8, repsMax: 10, unit: 'reps', tracksLoad: true, lastLoadKg: 42.5 },
          { name: 'Gainage', sets: 3, repsMin: 30, repsMax: 45, unit: 'seconds', tracksLoad: false, lastLoadKg: null },
        ],
      },
      {
        name: 'Haut du corps A',
        exercises: [
          { name: 'Développé couché', sets: 3, repsMin: 8, repsMax: 10, unit: 'reps', tracksLoad: true, lastLoadKg: null },
        ],
      },
    ],
  })
})

test('les séries du jour sont regroupées par exercice, dans l ordre où elles ont été faites', async () => {
  seed({
    profile: [profile],
    session_sets: [
      { exercise_id: 'fentes', load_kg: 12, reps: 10, set_number: 1, performed_at: '2026-12-02T18:30:00Z', sessions: { session_date: TODAY }, exercises: { name: 'Fentes', unit: 'reps' } },
      { exercise_id: 'presse', load_kg: 42.5, reps: 8, set_number: 2, performed_at: '2026-12-02T18:20:00Z', sessions: { session_date: TODAY }, exercises: { name: 'Presse à cuisses', unit: 'reps' } },
      { exercise_id: 'presse', load_kg: 40, reps: 10, set_number: 1, performed_at: '2026-12-02T18:15:00Z', sessions: { session_date: TODAY }, exercises: { name: 'Presse à cuisses', unit: 'reps' } },
      { exercise_id: 'gainage', load_kg: null, reps: 45, set_number: 1, performed_at: '2026-12-02T18:40:00Z', sessions: { session_date: TODAY }, exercises: { name: 'Gainage', unit: 'seconds' } },
    ],
  })

  const { todaySets } = await load()

  expect(todaySets).toEqual([
    { exercise: 'Presse à cuisses', unit: 'reps', sets: [{ loadKg: 40, reps: 10 }, { loadKg: 42.5, reps: 8 }] },
    { exercise: 'Fentes', unit: 'reps', sets: [{ loadKg: 12, reps: 10 }] },
    { exercise: 'Gainage', unit: 'seconds', sets: [{ loadKg: null, reps: 45 }] },
  ])
})

test('la montre : une liste par mesure, et le sommeil par nuit', async () => {
  seed({
    profile: [profile],
    health_daily: [
      { day: '2026-11-30', metric: 'steps', value: 8000 },
      { day: '2026-11-30', metric: 'resting_hr', value: 61 },
      { day: '2026-12-01', metric: 'steps', value: 8400 },
      { day: '2026-12-01', metric: 'hrv', value: 48 },
    ],
    health_sleep: [
      { night: '2026-12-01', asleep_h: 6.5 },
      { night: TODAY, asleep_h: 7.25 },
    ],
  })

  const { watch } = await load()

  expect(watch).toEqual({ steps: [8000, 8400], restingHr: [61], hrv: [48], sleepHours: [6.5, 7.25], today: null, lastSyncAt: null })
})

// « Mesures du jour » envoie la journée en cours toutes les heures (11/12/2026). Toute ligne du jour
// porte son `updated_at`, réécrit par chaque envoi qui la porte.
test('la journée en cours est mise à part, datée de son dernier envoi', async () => {
  seed({
    profile: [profile],
    health_daily: [
      { day: '2026-12-01', metric: 'steps', value: 8400, updated_at: '2026-12-02T06:30:00+00:00' },
      { day: TODAY, metric: 'resting_hr', value: 57, updated_at: '2026-12-02T09:05:00+00:00' },
      { day: TODAY, metric: 'steps', value: 4210, updated_at: '2026-12-02T13:05:00+00:00' },
      { day: TODAY, metric: 'distance_km', value: 3.14, updated_at: '2026-12-02T13:05:00+00:00' },
    ],
    // « Mesures » (les 7 jours précédents) a envoyé après, sans rien d'aujourd'hui.
    health_syncs: [{ received_at: '2026-12-02T13:40:00+00:00', days: 54 }],
  })

  const { watch } = await load()

  expect(watch).toEqual({
    steps: [8400],
    restingHr: [],
    hrv: [],
    sleepHours: [],
    today: { at: '2026-12-02T13:05:00.000Z', values: { steps: 4210, distance_km: 3.14, resting_hr: 57 } },
    lastSyncAt: '2026-12-02T13:40:00.000Z',
  })
})

test('le coach lit la journée en cours, et le dernier envoi qui a apporté des mesures', async () => {
  await load()

  const daily = backend.requests.find((url) => url.pathname.endsWith('/health_daily'))
  expect(daily?.searchParams.getAll('day')).toEqual(['gte.2026-11-25', `lte.${TODAY}`])
  expect(daily?.searchParams.get('metric')).toBe('in.(steps,distance_km,exercise_min,stand_hours,flights,resting_hr,hrv)')
  const syncs = backend.requests.find((url) => url.pathname.endsWith('/health_syncs'))
  expect(syncs?.searchParams.get('days')).toBe('gt.0')
  expect(syncs?.searchParams.get('order')).toBe('received_at.desc')
  expect(syncs?.searchParams.get('limit')).toBe('1')
})

test('sans mesure du jour, le dernier envoi reçu est donné', async () => {
  seed({ profile: [profile], health_syncs: [{ received_at: '2026-12-01T21:10:00+00:00', days: 18 }] })

  const { watch } = await load()

  expect(watch.today).toBeNull()
  expect(watch.lastSyncAt).toBe('2026-12-01T21:10:00.000Z')
})

test('une panne du journal des envois est levée', async () => {
  backend.failing.add('health_syncs')

  await expect(load()).rejects.toMatchObject({ message: 'Panne simulée' })
})

test('le dernier bilan et les propositions en attente encore valables sont lus', async () => {
  seed({
    profile: [profile],
    weekly_reviews: [{ week_of: '2026-11-23', commentary: ['Trois séances sur quatre.', 3] }],
    proposals: [
      { type: 'load', content: { target: 'presse-cuisses', change: { loadKg: 36 } }, reasoning: 'Stagnation.', proposed_on: '2026-11-30' },
      // Une semaine passée sans réponse : la proposition a expiré.
      { type: 'protein_target', content: { target: 'protein', change: { grams: 110 } }, reasoning: 'Cible ratée.', proposed_on: '2026-11-24' },
      { type: 'load', content: { target: 'presse-cuisses' }, reasoning: 'Sans changement.', proposed_on: '2026-11-30' },
    ],
  })

  const { lastReview, pendingProposals } = await load()

  expect(lastReview).toEqual({ weekOf: '2026-11-23', commentary: ['Trois séances sur quatre.'] })
  expect(pendingProposals).toEqual([{ kind: 'load', target: 'presse-cuisses', change: { loadKg: 36 } }])
})

test('une base vide donne un résumé vide, sans erreur', async () => {
  const snapshot = await load()

  expect(snapshot).toMatchObject({
    nutrition: [],
    morningWeights: [],
    eveningWeights: [],
    waists: [],
    sessions: [],
    program: null,
    todaySets: [],
    watch: { steps: [], restingHr: [], hrv: [], sleepHours: [], today: null, lastSyncAt: null },
    lastReview: null,
    pendingProposals: [],
  })
})
