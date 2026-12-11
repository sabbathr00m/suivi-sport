import type { HealthDay } from '../../lib/domain/health'
import { HEALTH_METRICS, type HealthMetric } from '../../lib/domain/healthMetrics'
import type { SleepNight } from '../../lib/domain/sleep'
import { addDays } from '../../lib/domain/week'
import { supabase } from '../../lib/supabase'

/** Données de la montre lues pour les vues : la période « 6 mois » des graphiques. */
export const HEALTH_VIEW_DAYS = 183

/**
 * PostgREST renvoie au plus 1000 lignes par réponse ; six mois de neuf mesures en font plus.
 * Les mesures quotidiennes se lisent donc par pages.
 */
const PAGE_ROWS = 1000

export type HealthData = {
  daily: HealthDay[]
  nights: SleepNight[]
  lastSyncAt: string | null
  /**
   * Heure de réception (ISO) des pas d'hier et d'aujourd'hui tels qu'en base, par jour : leur
   * `updated_at`, réécrit par chaque envoi qui les porte ; un jour sans pas n'y figure pas. Elle date
   * une journée encore partielle, ce que `lastSyncAt` ne peut pas faire : « Mesures » (7 jours
   * précédents) peut envoyer après « Mesures du jour » sans rien apporter d'aujourd'hui (11/12/2026).
   * Indexée par jour comme `daily` : la lecture de la veille reste juste quand l'écran passe minuit.
   */
  stepsReceivedAt: Record<string, string>
}

const isHealthMetric = (metric: string): metric is HealthMetric =>
  (HEALTH_METRICS as readonly string[]).includes(metric)

/** Toutes les mesures quotidiennes depuis `since`, page par page. */
async function readDaily(since: string): Promise<{ day: string; metric: string; value: number }[]> {
  const rows: { day: string; metric: string; value: number }[] = []
  for (let from = 0; ; from += PAGE_ROWS) {
    const { data, error } = await supabase
      .from('health_daily')
      .select('day, metric, value')
      .gte('day', since)
      // Ordre total (une ligne par jour et par mesure) : les pages ne se chevauchent pas.
      .order('day')
      .order('metric')
      .range(from, from + PAGE_ROWS - 1)
    if (error) throw error
    rows.push(...data)
    if (data.length < PAGE_ROWS) return rows
  }
}

/**
 * Aujourd'hui, Parcourir et les détails lisent la même montre : une lecture de moins d'une
 * minute est partagée. Une lecture ratée n'est jamais gardée.
 */
const SHARED_MS = 60_000
const shared = new Map<string, { at: number; reading: Promise<HealthData> }>()

/** Oublie les lectures partagées (tests). */
export function clearHealthCache(): void {
  shared.clear()
}

/**
 * Données de la montre pour les 183 jours qui finissent le `today`. `fresh` relit toujours :
 * au retour dans l'app ou sur « Réessayer », la montre a pu envoyer entre-temps.
 */
export function fetchHealth(today: string, options: { fresh?: boolean } = {}): Promise<HealthData> {
  const recent = shared.get(today)
  if (!options.fresh && recent && Date.now() - recent.at < SHARED_MS) return recent.reading
  const reading = readHealth(today)
  shared.set(today, { at: Date.now(), reading })
  reading.catch(() => {
    if (shared.get(today)?.reading === reading) shared.delete(today)
  })
  return reading
}

/** Lecture seule, sous RLS, comme le bilan. Une erreur de lecture est levée. */
async function readHealth(today: string): Promise<HealthData> {
  const since = addDays(today, -HEALTH_VIEW_DAYS)
  const [daily, sleep, syncs, recentSteps] = await Promise.all([
    readDaily(since),
    supabase
      .from('health_sleep')
      .select('night, asleep_h, deep_h, core_h, rem_h, awake_h, sleep_start, sleep_end')
      .gte('night', since)
      .order('night'),
    // Une synchronisation vide (aucun jour reçu) ne prouve pas que la montre a parlé.
    supabase
      .from('health_syncs')
      .select('received_at')
      .gt('days', 0)
      .order('received_at', { ascending: false })
      .limit(1),
    // Heure des derniers envois qui ont porté les pas d'hier et d'aujourd'hui (deux lignes au plus) :
    // une journée encore partielle se date (« Mesures du jour », toutes les heures depuis le 11/12/2026).
    supabase
      .from('health_daily')
      .select('day, updated_at')
      .eq('metric', 'steps')
      .gte('day', addDays(today, -1))
      .lte('day', today),
  ])
  if (sleep.error) throw sleep.error
  if (syncs.error) throw syncs.error
  if (recentSteps.error) throw recentSteps.error

  return {
    daily: daily.flatMap((row) =>
      isHealthMetric(row.metric) ? [{ day: row.day, metric: row.metric, value: row.value }] : [],
    ),
    nights: sleep.data.map((row) => ({
      night: row.night,
      asleepH: row.asleep_h,
      deepH: row.deep_h,
      coreH: row.core_h,
      remH: row.rem_h,
      awakeH: row.awake_h,
      start: row.sleep_start,
      end: row.sleep_end,
    })),
    lastSyncAt: syncs.data[0] ? new Date(syncs.data[0].received_at).toISOString() : null,
    stepsReceivedAt: Object.fromEntries(
      recentSteps.data.flatMap((row): [string, string][] =>
        row.updated_at ? [[row.day, new Date(row.updated_at).toISOString()]] : [],
      ),
    ),
  }
}
