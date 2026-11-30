import { supabase } from '../../lib/supabase'
import type { MealPhotoAnswer, MealPhotoRequest } from './mealPhotoTypes'

/** Envoie la photo réduite et les précisions au serveur, avec le jeton de la session en cours. */
export async function estimateMeal(body: MealPhotoRequest): Promise<MealPhotoAnswer> {
  const { data } = await supabase.auth.getSession()
  const token = data.session?.access_token
  if (!token) throw new Error('Session expirée.')

  const response = await fetch('/api/meal-photo', {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
    body: JSON.stringify(body),
  })
  if (!response.ok) throw new Error(`Estimation indisponible (${response.status}).`)
  return (await response.json()) as MealPhotoAnswer
}
