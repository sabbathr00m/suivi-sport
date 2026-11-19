import { supabase } from '../../lib/supabase'

export type Measurement = {
  /** Jour calendaire à Paris, `yyyy-MM-dd`. */
  measuredOn: string
  weightKg: number
  waistCm: number
  armCm: number | null
  thighCm: number | null
  chestCm: number | null
}

export async function fetchMeasurements(): Promise<Measurement[]> {
  const { data, error } = await supabase
    .from('measurements')
    .select('measured_on, weight_kg, waist_cm, arm_cm, thigh_cm, chest_cm')
    .order('measured_on')
  if (error) throw error

  return data.map((row) => ({
    measuredOn: row.measured_on,
    weightKg: row.weight_kg,
    waistCm: row.waist_cm,
    armCm: row.arm_cm,
    thighCm: row.thigh_cm,
    chestCm: row.chest_cm,
  }))
}

/** Une mesure par jour : une nouvelle saisie le même jour remplace la précédente. */
export async function saveMeasurement(input: Measurement): Promise<void> {
  const { error } = await supabase.from('measurements').upsert(
    {
      measured_on: input.measuredOn,
      weight_kg: input.weightKg,
      waist_cm: input.waistCm,
      arm_cm: input.armCm,
      thigh_cm: input.thighCm,
      chest_cm: input.chestCm,
    },
    { onConflict: 'user_id,measured_on' },
  )
  if (error) throw error
}
