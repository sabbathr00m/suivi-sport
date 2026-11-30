import { z } from 'zod'
import type { MealPhotoAnswer, MealPhotoMediaType } from '../../src/features/nutrition/mealPhotoTypes.js'
import { containsMedicalAdvice, mentionsCalories } from './guards.js'

/** Image en base64 : environ 2,2 Mo une fois décodée, sous les 4,5 Mo d'un corps Vercel. */
export const MAX_IMAGE_BASE64 = 3_000_000
export const MAX_NOTE_LENGTH = 300
/** Bornes de vraisemblance d'un aliment dans une portion, et des protéines d'un repas. */
export const MAX_FOOD_GRAMS = 2000
export const MAX_PROTEIN_G = 300
/** Le nom du plat devient le libellé du repas : il doit tenir dans une ligne. */
export const MAX_DISH_LENGTH = 80

export const NOT_A_MEAL = 'Je ne vois pas de repas sur cette photo.'

/** Corps de `/api/meal-photo`, borné : une photo réduite sur le téléphone et quelques mots. */
export const MealPhotoRequestSchema = z.object({
  image: z
    .string()
    .min(16)
    .max(MAX_IMAGE_BASE64)
    .regex(/^[A-Za-z0-9+/]+={0,2}$/),
  mediaType: z.enum(['image/jpeg', 'image/png', 'image/webp']),
  note: z.string().trim().max(MAX_NOTE_LENGTH).default(''),
})

/** Ce que le modèle doit renvoyer ; tout le reste est vérifié ici, pas cru sur parole. */
export const MealModelOutputSchema = z.object({
  isMeal: z.boolean(),
  dish: z.string(),
  items: z.array(z.object({ food: z.string(), grams: z.number(), proteinG: z.number() })),
  lowG: z.number(),
  highG: z.number(),
  unseen: z.string(),
})

/** Premiers octets de chaque format : un fichier d'un autre type n'atteint jamais le modèle. */
const SIGNATURES: Record<MealPhotoMediaType, (head: Buffer) => boolean> = {
  'image/jpeg': (head) => head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff,
  'image/png': (head) => head.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
  'image/webp': (head) => head.toString('latin1', 0, 4) === 'RIFF' && head.toString('latin1', 8, 12) === 'WEBP',
}

export function matchesMediaType(base64: string, mediaType: MealPhotoMediaType): boolean {
  // 16 caractères de base64 donnent les 12 premiers octets, assez pour chaque signature.
  return SIGNATURES[mediaType](Buffer.from(base64.slice(0, 16), 'base64'))
}

export type Shaped = { ok: true; answer: MealPhotoAnswer } | { ok: false; reason: string }

const reject = (reason: string): Shaped => ({ ok: false, reason })
const offLimits = (text: string) => mentionsCalories(text) || containsMedicalAdvice(text)

/**
 * Vérifie la sortie du modèle et la met en forme : valeurs vraisemblables, arrondies au gramme
 * (borne basse vers le bas, borne haute vers le haut), fourchette élargie si le détail en sort,
 * chiffre proposé à la borne basse, et rien sur les calories ni le médical.
 */
export function shapeEstimate(output: unknown): Shaped {
  const parsed = MealModelOutputSchema.safeParse(output)
  if (!parsed.success) return reject('schema')
  const { isMeal, dish, items, lowG, highG, unseen } = parsed.data
  if (!isMeal) return { ok: true, answer: { estimate: null, message: NOT_A_MEAL } }

  const plausible =
    items.every(
      (item) =>
        item.grams > 0 && item.grams <= MAX_FOOD_GRAMS && item.proteinG >= 0 && item.proteinG <= MAX_PROTEIN_G,
    ) &&
    lowG >= 0 &&
    lowG <= highG &&
    highG <= MAX_PROTEIN_G
  if (!plausible) return reject('out_of_bounds')
  if ([dish, ...items.map((item) => item.food)].some(offLimits)) return reject('off_limits_text')

  const rounded = items.map((item) => ({
    food: item.food.trim(),
    grams: Math.round(item.grams),
    proteinG: Math.round(item.proteinG),
  }))
  const total = rounded.reduce((sum, item) => sum + item.proteinG, 0)
  if (total > MAX_PROTEIN_G) return reject('out_of_bounds')
  // Le détail et le total ne doivent pas se contredire : la fourchette contient la somme.
  const low = Math.min(Math.floor(lowG), total)
  const high = Math.max(Math.ceil(highG), total)

  return {
    ok: true,
    answer: {
      estimate: {
        dish: dish.trim().slice(0, MAX_DISH_LENGTH) || 'Repas',
        items: rounded,
        lowG: low,
        highG: high,
        suggestedG: low,
        unseen: offLimits(unseen) ? '' : unseen.trim(),
      },
    },
  }
}
