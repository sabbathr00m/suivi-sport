import { HRV_DROP_RATIO, RESTING_HR_RISE_BPM, SHORT_NIGHT_HOURS, type HealthDay, type HealthNight } from './health.js'
import type { HealthMetric } from './healthMetrics.js'
import { baselineAt, dailySeries, meanOf } from './series.js'
import { addDays } from './week.js'

// État de récupération du jour (conception, §9.3) : mêmes seuils que les signaux du bilan,
// lus au jour le jour. Une fréquence au repos en hausse ou une variabilité en baisse se lisent
// comme une récupération moins bonne, jamais comme un symptôme.

export type RecoveryReason = 'nuit-courte' | 'repos-haut' | 'variabilite-basse'

export type Recovery = {
  state: 'bonne' | 'moins-bonne' | 'inconnue'
  lastNightH: number | null
  restingHr: { recent: number | null; usual: number | null }
  hrv: { recent: number | null; usual: number | null }
  reasons: RecoveryReason[]
}

/** Jours récents comparés à l'habitude : le jour même et les deux précédents. */
export const RECENT_DAYS = 3

const round1 = (value: number) => Number(value.toFixed(1))

function vital(daily: HealthDay[], metric: HealthMetric, today: string) {
  const from = addDays(today, -(RECENT_DAYS - 1))
  const recent = meanOf(dailySeries(daily, metric, from, today))
  // L'habitude : médiane des 28 jours qui précèdent ces 3 jours.
  return { recent: recent === null ? null : round1(recent), usual: baselineAt(daily, metric, from) }
}

export function recoveryOf(daily: HealthDay[], nights: HealthNight[], today: string): Recovery {
  const lastNightH = nights.filter((night) => night.night === today).at(-1)?.asleepH ?? null
  const restingHr = vital(daily, 'resting_hr', today)
  const hrv = vital(daily, 'hrv', today)

  const reasons: RecoveryReason[] = []
  if (lastNightH !== null && lastNightH < SHORT_NIGHT_HOURS) reasons.push('nuit-courte')
  if (restingHr.recent !== null && restingHr.usual !== null && round1(restingHr.recent - restingHr.usual) >= RESTING_HR_RISE_BPM) {
    reasons.push('repos-haut')
  }
  if (hrv.recent !== null && hrv.usual !== null && hrv.recent <= hrv.usual * HRV_DROP_RATIO + 1e-9) {
    reasons.push('variabilite-basse')
  }

  const known =
    lastNightH !== null ||
    (restingHr.recent !== null && restingHr.usual !== null) ||
    (hrv.recent !== null && hrv.usual !== null)

  return {
    state: reasons.length > 0 ? 'moins-bonne' : known ? 'bonne' : 'inconnue',
    lastNightH,
    restingHr,
    hrv,
    reasons,
  }
}
