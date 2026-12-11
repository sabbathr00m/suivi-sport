/** Envois types de l'app Health Auto Export, au format documenté (relevé du 29/11/2026). */
export const metricsPayload = {
  data: {
    metrics: [
      { name: 'step_count', units: 'count', data: [
        { date: '2026-11-27 00:00:00 +0100', qty: 9120, source: 'Apple Watch' },
        { date: '2026-11-27 00:00:00 +0100', qty: 8432, source: 'iPhone' },
        { date: '2026-11-28 00:00:00 +0100', qty: 7015 } ] },
      { name: 'resting_heart_rate', units: 'count/min', data: [{ date: '2026-11-28 00:00:00 +0100', qty: 57 }] },
      { name: 'heart_rate_variability', units: 'ms', data: [
        { date: '2026-11-28 00:00:00 +0100', qty: 44 }, { date: '2026-11-28 00:00:00 +0100', qty: 50 } ] },
      { name: 'walking_running_distance', units: 'm', data: [{ date: '2026-11-28 00:00:00 +0100', qty: 5400 }] },
      { name: 'active_energy', units: 'kcal', data: [{ date: '2026-11-28 00:00:00 +0100', qty: 512 }] },
      { name: 'blood_oxygen_saturation', units: '%', data: [{ date: '2026-11-28 00:00:00 +0100', qty: 97 }] },
      { name: 'sleep_analysis', units: 'hr', data: [{
        date: '2026-11-29 00:00:00 +0100', totalSleep: 6.75, asleep: 0, core: 3.9, deep: 1.05, rem: 1.8,
        awake: 0.4, inBed: 7.3, sleepStart: '2026-11-28 23:52:00 +0100', sleepEnd: '2026-11-29 07:10:00 +0100' }] },
    ],
  },
}

export const workoutsPayload = {
  data: {
    workouts: [
      {
        id: 'A1B2-C3',
        name: 'Outdoor Walk',
        start: '2026-11-28 17:05:00 +0100',
        end: '2026-11-28 17:52:00 +0100',
        duration: 2820,
        activeEnergyBurned: { qty: 210, units: 'kcal' },
        distance: { qty: 3.9, units: 'km' },
        heartRate: {
          min: { qty: 84, units: 'count/min' },
          avg: { qty: 112, units: 'count/min' },
          max: { qty: 131, units: 'count/min' },
        },
      },
      {
        id: 'D4E5-F6',
        name: 'Traditional Strength Training',
        start: '2026-11-27 19:02:00 +0100',
        end: '2026-11-27 19:55:00 +0100',
        duration: 3180,
      },
    ],
  },
}

/**
 * Automatisation « Pesées » (11/12/2026) : le poids seul, « Summarize Data » désactivé, chaque
 * pesée avec son heure ; plus un résumé par jour (daté 00:00:00), qui doit être écarté.
 */
export const weighInsPayload = {
  data: {
    metrics: [
      { name: 'weight_body_mass', units: 'kg', data: [
        { date: '2026-12-10 00:00:00 +0100', qty: 84.6 },
        { date: '2026-12-11 19:40:00 +0100', qty: 85.1 },
        { date: '2026-12-11 07:02:13 +0100', qty: 84.2 } ] },
    ],
  },
}
