/** Formats d'image acceptés par le serveur ; le téléphone envoie toujours du JPEG. */
export type MealPhotoMediaType = 'image/jpeg' | 'image/png' | 'image/webp'

/** Corps envoyé à `/api/meal-photo` : la photo réduite, en base64, et les précisions de Brayan. */
export type MealPhotoRequest = {
  image: string
  mediaType: MealPhotoMediaType
  /** Ce que la photo ne montre pas (« 150 g de poulet sous la sauce ») ; vide si rien. */
  note: string
}

/** Un aliment du plat : poids estimé dans la portion et ses protéines, au gramme. */
export type MealItem = { food: string; grams: number; proteinG: number }

/** Estimation des protéines d'un repas : seulement des protéines, jamais de calories. */
export type MealEstimate = {
  /** Nom du plat, qui sert de libellé au repas ajouté. */
  dish: string
  items: MealItem[]
  lowG: number
  highG: number
  /** Chiffre proposé à l'ajout : la borne basse, mieux vaut sous-estimer ses protéines. */
  suggestedG: number
  /** Ce que la photo ne permet pas de voir, en une phrase ; vide si rien. */
  unseen: string
}

/** Réponse de `/api/meal-photo` : une estimation, ou un message quand la photo ne montre pas de repas. */
export type MealPhotoAnswer = { estimate: MealEstimate } | { estimate: null; message: string }
