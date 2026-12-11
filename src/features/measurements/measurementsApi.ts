import { weighInOf, type WeighIn } from '../../lib/domain/weight'
import { parisInstant } from '../../lib/domain/week'
import { supabase } from '../../lib/supabase'
import { overlayTape, type Tape } from './tape'

export type Measurement = {
  /** Jour calendaire à Paris, `yyyy-MM-dd`. */
  measuredOn: string
  /**
   * Poids d'une ancienne pesée hebdomadaire (table measurements, jusqu'au 11/12/2026) ; null
   * ensuite : le poids vit dans les pesées horodatées (`fetchWeighIns`).
   */
  weightKg: number | null
  /** Null quand la saisie du jour n'a que d'autres mensurations (11/12/2026). */
  waistCm: number | null
  armCm: number | null
  thighCm: number | null
  chestCm: number | null
}

/** PostgREST renvoie au plus 1 000 lignes par réponse : un an de pesées se lit par pages. */
const PAGE_ROWS = 1000

/**
 * Mensurations par jour, triées : les anciennes lignes hebdomadaires (poids et tour de taille,
 * table measurements, que la nouvelle app n'écrit plus) et les saisies sans poids
 * (tape_measurements, 11/12/2026), qui remplacent les mensurations du même jour.
 */
export async function fetchMeasurements(): Promise<Measurement[]> {
  const [weekly, tapes] = await Promise.all([
    supabase
      .from('measurements')
      .select('measured_on, weight_kg, waist_cm, arm_cm, thigh_cm, chest_cm')
      .order('measured_on'),
    supabase.from('tape_measurements').select('measured_on, waist_cm, arm_cm, thigh_cm, chest_cm').order('measured_on'),
  ])
  if (weekly.error) throw weekly.error
  if (tapes.error) throw tapes.error

  const byDay = new Map<string, Measurement>()
  for (const row of weekly.data) {
    byDay.set(row.measured_on, {
      measuredOn: row.measured_on,
      weightKg: row.weight_kg,
      waistCm: row.waist_cm,
      armCm: row.arm_cm,
      thighCm: row.thigh_cm,
      chestCm: row.chest_cm,
    })
  }
  for (const row of tapes.data) {
    const tape = { waistCm: row.waist_cm, armCm: row.arm_cm, thighCm: row.thigh_cm, chestCm: row.chest_cm }
    byDay.set(row.measured_on, overlayTape(row.measured_on, byDay.get(row.measured_on), tape))
  }
  return [...byDay.values()].sort((a, b) => a.measuredOn.localeCompare(b.measuredOn))
}

/**
 * Pesées horodatées depuis le jour `since` (minuit à Paris), page par page, avec leur jour et
 * leur demi-journée de Paris calculés une fois.
 */
export async function fetchWeighIns(since: string): Promise<WeighIn[]> {
  const weighIns: WeighIn[] = []
  for (let from = 0; ; from += PAGE_ROWS) {
    const { data, error } = await supabase
      .from('weigh_ins')
      .select('measured_at, weight_kg, source')
      .gte('measured_at', parisInstant(since))
      // Ordre total (une pesée par instant) : les pages ne se chevauchent pas.
      .order('measured_at')
      .range(from, from + PAGE_ROWS - 1)
    if (error) throw error
    for (const row of data) weighIns.push(weighInOf({ at: row.measured_at, kg: row.weight_kg, source: row.source }))
    if (data.length < PAGE_ROWS) return weighIns
  }
}

/**
 * Une pesée saisie à la main, à l'instant de l'enregistrement. La nouvelle app n'écrit plus dans
 * measurements, que l'app d'avant lit encore avec un poids obligatoire (11/12/2026).
 */
export async function saveWeighIn(input: { at: string; kg: number }): Promise<void> {
  const { error } = await supabase
    .from('weigh_ins')
    .upsert({ measured_at: input.at, weight_kg: input.kg, source: 'manuel' }, { onConflict: 'user_id,measured_at' })
  if (error) throw error
}

/**
 * Tour de taille et mensurations du jour : les quatre colonnes partent, une valeur vide valant
 * null, si bien qu'une nouvelle saisie le même jour remplace la précédente.
 */
export async function saveTapeMeasurement(day: string, tape: Tape): Promise<void> {
  const { error } = await supabase.from('tape_measurements').upsert(
    {
      measured_on: day,
      waist_cm: tape.waistCm,
      arm_cm: tape.armCm,
      thigh_cm: tape.thighCm,
      chest_cm: tape.chestCm,
    },
    { onConflict: 'user_id,measured_on' },
  )
  if (error) throw error
}
