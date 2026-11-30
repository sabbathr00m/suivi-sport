/** Catégories de mesures, dans l'ordre validé de leurs couleurs (conception, §7.1). */
export type Category = 'seance' | 'corps' | 'proteines' | 'sommeil' | 'activite' | 'coeur'

/** Une catégorie, ou la teinte des actions et des éléments qui n'appartiennent à aucune catégorie. */
export type Tone = Category | 'teinte'

export const CATEGORY_ORDER: readonly Category[] = ['seance', 'corps', 'proteines', 'sommeil', 'activite', 'coeur']

export const CATEGORY_LABEL: Record<Category, string> = {
  seance: 'Entraînement',
  corps: 'Corps',
  proteines: 'Protéines',
  sommeil: 'Sommeil',
  activite: 'Activité',
  coeur: 'Cœur',
}
