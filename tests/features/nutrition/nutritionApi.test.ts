// @vitest-environment node
import { beforeEach, expect, test, vi } from 'vitest'

// Le vrai client Supabase, branché sur un faux serveur : seul le réseau est simulé.
vi.mock('../../../src/lib/supabase', async () => ({
  supabase: (await import('../fakePostgrest')).backend.client,
}))

import {
  fetchDay,
  fetchFirstNutritionDay,
  fetchNutritionRange,
  fetchProfile,
} from '../../../src/features/nutrition/nutritionApi'
import { backend } from '../fakePostgrest'

beforeEach(() => {
  backend.tables.nutrition_days = []
  backend.requests.length = 0
})

test('les protéines d’une plage de jours', async () => {
  backend.tables.nutrition_days = [
    { day: '2026-11-12', protein_g: 125, target_met: true },
    { day: '2026-11-14', protein_g: 98, target_met: false },
  ]

  expect(await fetchNutritionRange('2026-11-12', '2026-11-18')).toEqual([
    { day: '2026-11-12', proteinG: 125, targetMet: true },
    { day: '2026-11-14', proteinG: 98, targetMet: false },
  ])
  const request = backend.requests.at(-1)!
  expect(request.searchParams.getAll('day')).toEqual(['gte.2026-11-12', 'lte.2026-11-18'])
})

test('le premier jour où des protéines ont été saisies', async () => {
  backend.tables.nutrition_days = [{ day: '2026-11-20' }, { day: '2026-11-19' }]

  expect(await fetchFirstNutritionDay()).toBe('2026-11-19')
  // Un jour vide (ni grammes ni cible atteinte) n'est pas une saisie.
  expect(backend.requests.at(-1)!.searchParams.get('or')).toBe('(protein_g.gt.0,target_met.eq.true)')
})

test('sans aucune saisie, pas de premier jour', async () => {
  expect(await fetchFirstNutritionDay()).toBeNull()
})

// — Heure des repas (11/12/2026) —

test('la journée garde l’heure de chaque repas ; une heure mal formée se perd, jamais le repas', async () => {
  backend.tables.nutrition_days = [
    {
      entries: [
        { label: 'Skyr', grams: 20, time: '08:15' },
        // Saisie d'avant le 11/12, ou réécrite par l'ancienne version : sans heure.
        { label: 'Poulet', grams: 45 },
        { label: 'Shaker', grams: 25, time: '25:00' },
      ],
      deviation_declared: false,
    },
  ]

  // Strictement : un repas sans heure n'a pas de clé `time`, rien de nul n'est réécrit en base.
  expect(await fetchDay('2026-12-02')).toStrictEqual({
    entries: [
      { label: 'Skyr', grams: 20, time: '08:15' },
      { label: 'Poulet', grams: 45 },
      { label: 'Shaker', grams: 25 },
    ],
    deviationDeclared: false,
  })
})

test('les repas récurrents restent des modèles sans heure', async () => {
  backend.tables.profile = [{ protein_target_g: 120, quick_meals: [{ label: 'Skyr', grams: 20, time: '08:15' }] }]

  expect(await fetchProfile()).toStrictEqual({ proteinTargetG: 120, quickMeals: [{ label: 'Skyr', grams: 20 }] })
})
