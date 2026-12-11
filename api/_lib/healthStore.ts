import { createClient } from '@supabase/supabase-js'
import type { Database } from '../../src/lib/database.types.js'
import type { DailyRow, SleepRow, WeighInSample, WorkoutRow } from './healthAutoExport.js'

export type SyncRecord = {
  automation: string | null
  days: number
  nights: number
  workouts: number
  /** Pesées reçues (11/12/2026). */
  weighIns: number
  ignored: string[]
}

/** Tout ce que `/api/health` écrit en base. */
export interface HealthStore {
  upsertDaily(rows: DailyRow[]): Promise<void>
  upsertNights(rows: SleepRow[]): Promise<void>
  upsertWorkouts(rows: WorkoutRow[]): Promise<void>
  upsertWeighIns(rows: WeighInSample[]): Promise<void>
  recordSync(sync: SyncRecord): Promise<void>
}

/** Taille d'un lot d'écriture : un envoi d'historique peut compter des milliers de lignes. */
export const UPSERT_CHUNK = 500

export function inChunks<T>(rows: T[], size = UPSERT_CHUNK): T[][] {
  const chunks: T[][] = []
  for (let start = 0; start < rows.length; start += size) chunks.push(rows.slice(start, start + size))
  return chunks
}

/**
 * Écrit au nom de HEALTH_USER_ID avec la clé secrète : l'envoi de l'iPhone n'a pas de session
 * Supabase, il s'authentifie par son jeton. Lève une erreur si une variable manque.
 */
export function supabaseHealthStore(): HealthStore {
  const url = process.env.VITE_SUPABASE_URL
  const key = process.env.SUPABASE_SECRET_KEY
  const userId = process.env.HEALTH_USER_ID
  if (!url || !key || !userId) {
    throw new Error('VITE_SUPABASE_URL, SUPABASE_SECRET_KEY ou HEALTH_USER_ID manquante côté serveur.')
  }
  const db = createClient<Database>(url, key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  })
  const updatedAt = new Date().toISOString()

  return {
    async upsertDaily(rows) {
      for (const chunk of inChunks(rows)) {
        const { error } = await db.from('health_daily').upsert(
          chunk.map((row) => ({ user_id: userId, day: row.day, metric: row.metric, value: row.value, updated_at: updatedAt })),
          { onConflict: 'user_id,day,metric' },
        )
        if (error) throw error
      }
    },

    async upsertNights(rows) {
      for (const chunk of inChunks(rows)) {
        const { error } = await db.from('health_sleep').upsert(
          chunk.map((row) => ({
            user_id: userId,
            night: row.night,
            asleep_h: row.asleepH,
            deep_h: row.deepH,
            core_h: row.coreH,
            rem_h: row.remH,
            awake_h: row.awakeH,
            in_bed_h: row.inBedH,
            sleep_start: row.sleepStart,
            sleep_end: row.sleepEnd,
            updated_at: updatedAt,
          })),
          { onConflict: 'user_id,night' },
        )
        if (error) throw error
      }
    },

    async upsertWorkouts(rows) {
      for (const chunk of inChunks(rows)) {
        const { error } = await db.from('health_workouts').upsert(
          chunk.map((row) => ({
            user_id: userId,
            external_id: row.externalId,
            kind: row.kind,
            started_at: row.startedAt,
            ended_at: row.endedAt,
            duration_s: row.durationS,
            avg_hr: row.avgHr,
            max_hr: row.maxHr,
            distance_km: row.distanceKm,
            updated_at: updatedAt,
          })),
          { onConflict: 'user_id,external_id' },
        )
        if (error) throw error
      }
    },

    // Les pesées de la balance : une ligne par instant, que chaque envoi réécrit sans doublon.
    async upsertWeighIns(rows) {
      for (const chunk of inChunks(rows)) {
        const { error } = await db.from('weigh_ins').upsert(
          chunk.map((row) => ({
            user_id: userId,
            measured_at: row.measuredAt,
            weight_kg: row.weightKg,
            source: 'sante' as const,
          })),
          { onConflict: 'user_id,measured_at' },
        )
        if (error) throw error
      }
    },

    async recordSync(sync) {
      const { error } = await db.from('health_syncs').insert({
        user_id: userId,
        automation: sync.automation,
        days: sync.days,
        nights: sync.nights,
        workouts: sync.workouts,
        weigh_ins: sync.weighIns,
        ignored: sync.ignored,
      })
      if (error) throw error
    },
  }
}
