import type { Json } from '../../lib/database.types'
import { supabase } from '../../lib/supabase'

export type Meal = { label: string; grams: number }

export type NutritionProfile = { proteinTargetG: number; quickMeals: Meal[] }

export type NutritionDay = { entries: Meal[]; deviationDeclared: boolean }

export type SaveDayInput = NutritionDay & { day: string; proteinG: number; targetMet: boolean }

/** Lit une liste de repas stockée en JSON, en écartant tout ce qui n'en a pas la forme. */
function toMeals(value: Json): Meal[] {
  if (!Array.isArray(value)) return []
  return value.flatMap((item) => {
    if (item === null || typeof item !== 'object' || Array.isArray(item)) return []
    const { label, grams } = item
    return typeof label === 'string' && typeof grams === 'number' ? [{ label, grams }] : []
  })
}

export async function fetchProfile(): Promise<NutritionProfile> {
  const { data, error } = await supabase
    .from('profile')
    .select('protein_target_g, quick_meals')
    .single()
  if (error) throw error
  return { proteinTargetG: data.protein_target_g, quickMeals: toMeals(data.quick_meals) }
}

/** Journée déjà saisie pour ce jour calendaire (`yyyy-MM-dd`), ou `null`. */
export async function fetchDay(day: string): Promise<NutritionDay | null> {
  const { data, error } = await supabase
    .from('nutrition_days')
    .select('entries, deviation_declared')
    .eq('day', day)
    .maybeSingle()
  if (error) throw error
  return data && { entries: toMeals(data.entries), deviationDeclared: data.deviation_declared }
}

/** Écrit la journée entière : une ligne par jour, remplacée à chaque saisie. */
export async function saveDay(input: SaveDayInput): Promise<void> {
  const { error } = await supabase.from('nutrition_days').upsert(
    {
      day: input.day,
      entries: input.entries,
      protein_g: input.proteinG,
      target_met: input.targetMet,
      deviation_declared: input.deviationDeclared,
    },
    { onConflict: 'user_id,day' },
  )
  if (error) throw error
}

/** Marque la journée comme écart, sans toucher aux saisies déjà faites ce jour-là. */
export async function declareDeviation(day: string): Promise<void> {
  // L'upsert ne réécrit que les colonnes envoyées : les repas du jour restent en place.
  const { error } = await supabase
    .from('nutrition_days')
    .upsert({ day, deviation_declared: true }, { onConflict: 'user_id,day' })
  if (error) throw error
}

export async function saveQuickMeals(meals: Meal[]): Promise<void> {
  const { data: auth } = await supabase.auth.getUser()
  if (!auth.user) throw new Error('Session expirée.')
  const { error } = await supabase
    .from('profile')
    .update({ quick_meals: meals, updated_at: new Date().toISOString() })
    .eq('user_id', auth.user.id)
  if (error) throw error
}
