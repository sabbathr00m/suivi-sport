import { expect, test } from 'vitest'
import type { HealthDay, HealthNight } from '../../src/lib/domain/health'
import { recoveryOf } from '../../src/lib/domain/recovery'
import { addDays } from '../../src/lib/domain/week'

const TODAY = '2026-11-30'

/** 28 jours d'habitude (du J−30 au J−3), puis les 3 derniers jours (J−2 à J). */
function history(recent: { hr: number; hrv: number }): HealthDay[] {
  const days: HealthDay[] = []
  for (let offset = 30; offset >= 3; offset--) {
    days.push({ day: addDays(TODAY, -offset), metric: 'resting_hr', value: 56 })
    days.push({ day: addDays(TODAY, -offset), metric: 'hrv', value: 46 })
  }
  for (let offset = 2; offset >= 0; offset--) {
    days.push({ day: addDays(TODAY, -offset), metric: 'resting_hr', value: recent.hr })
    days.push({ day: addDays(TODAY, -offset), metric: 'hrv', value: recent.hrv })
  }
  return days
}

const nightOk: HealthNight[] = [{ night: TODAY, asleepH: 7 }]

test('récupération moins bonne après une nuit courte', () => {
  expect(recoveryOf(history({ hr: 56, hrv: 46 }), [{ night: TODAY, asleepH: 5.67 }], TODAY)).toMatchObject({
    state: 'moins-bonne',
    lastNightH: 5.67,
    reasons: ['nuit-courte'],
  })
})

test('fréquence au repos +5 bpm sur 3 jours', () => {
  const recovery = recoveryOf(history({ hr: 61, hrv: 46 }), nightOk, TODAY)
  expect(recovery.reasons).toEqual(['repos-haut'])
  expect(recovery.restingHr).toEqual({ recent: 61, usual: 56 })
})

test('variabilité à 80 % de l’habitude', () => {
  expect(recoveryOf(history({ hr: 56, hrv: 36.8 }), nightOk, TODAY).reasons).toEqual(['variabilite-basse'])
  expect(recoveryOf(history({ hr: 56, hrv: 37 }), nightOk, TODAY).reasons).toEqual([])
})

test('tout dans les habitudes : bonne', () => {
  expect(recoveryOf(history({ hr: 57, hrv: 44 }), nightOk, TODAY).state).toBe('bonne')
})

test('sans nuit ni habitude, inconnue', () => {
  expect(recoveryOf([], [], TODAY)).toEqual({
    state: 'inconnue',
    lastNightH: null,
    restingHr: { recent: null, usual: null },
    hrv: { recent: null, usual: null },
    reasons: [],
  })
})

test('la nuit d’hier ne compte pas pour aujourd’hui', () => {
  expect(recoveryOf([], [{ night: addDays(TODAY, -1), asleepH: 5 }], TODAY).state).toBe('inconnue')
})
