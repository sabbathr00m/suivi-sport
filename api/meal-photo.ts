import { callModel } from './_lib/anthropic.js'
import { verifyRequest } from './_lib/auth.js'
import { codeOf } from './_lib/errors.js'
import { PROTEIN_REFERENCES } from './_lib/expertise.js'
import { matchesMediaType, MealModelOutputSchema, MealPhotoRequestSchema, shapeEstimate } from './_lib/mealPhoto.js'

/**
 * Protéines d'un repas en photo (conception du 30/11/2026) : la photo, réduite sur le
 * téléphone, et les précisions de Brayan partent au modèle ; le code vérifie et met en forme
 * l'estimation. Rien n'est écrit en base : le repas s'ajoute côté client, après confirmation.
 * La photo n'est ni gardée ni journalisée.
 */

const RULES = `Vous estimez les protéines d’un repas de Brayan à partir d’une photo prise avec son iPhone et de ses précisions éventuelles. Brayan suit seulement ses protéines : ne parlez jamais de calories, de lipides ni de glucides.

Méthode :
1. Reconnaissez le plat et ses aliments. Pour un plat connu (croziflette, lasagnes, couscous…), partez de sa recette habituelle.
2. Estimez le poids de chaque aliment qui apporte des protéines dans la portion photographiée, d’après la taille de l’assiette, des couverts et des aliments visibles. Les précisions de Brayan priment sur la photo : un poids donné s’utilise tel quel, « grosse quantité » oriente vers le haut.
3. Calculez les protéines de chaque aliment avec les repères ci-dessous, ou à défaut la table Ciqual. Les aliments sans protéines notables (huile, beurre, crème en petite quantité, légumes verts) peuvent être omis.
4. Donnez dans lowG et highG une fourchette honnête, d’autant plus large qu’il y a d’inconnues : aliments cachés sous une sauce ou du fromage, marque d’un produit, taille de la portion. La somme des protéines des aliments doit être comprise dans la fourchette.
5. Dans unseen, dites en une phrase ce que la photo ne permet pas de voir et qui changerait le plus l’estimation, ou laissez vide.
Le nom du plat (dish) est court et en français : il servira de libellé au repas. Si la photo ne montre pas de repas, isMeal vaut false et le reste est vide.

${PROTEIN_REFERENCES}`

// Une réponse neuve à chaque fois : le corps d'une Response ne se lit qu'une fois.
const invalid = () => Response.json({ error: 'Requête invalide.' }, { status: 400 })
const unavailable = () => Response.json({ error: 'Estimation indisponible pour le moment.' }, { status: 502 })

export async function POST(request: Request): Promise<Response> {
  // Avant toute lecture du corps et tout appel payant : sans jeton valide, rien ne part.
  const user = await verifyRequest(request)
  if (!user) return Response.json({ error: 'Authentification requise.' }, { status: 401 })

  const parsed = MealPhotoRequestSchema.safeParse(await request.json().catch(() => null))
  // Un fichier qui n'est pas du type annoncé n'atteint jamais le modèle.
  if (!parsed.success || !matchesMediaType(parsed.data.image, parsed.data.mediaType)) return invalid()
  const { image, mediaType, note } = parsed.data

  try {
    const reply = await callModel('expert', {
      system: RULES,
      messages: [
        {
          role: 'user',
          content: [
            { type: 'image', source: { type: 'base64', media_type: mediaType, data: image } },
            { type: 'text', text: note ? `Précisions de Brayan : ${note}` : 'Pas de précision.' },
          ],
        },
      ],
      schema: MealModelOutputSchema,
    })
    // Le coût seulement : ni la photo ni les précisions ne partent au journal.
    console.info('Estimation de repas', {
      model: reply.model,
      inputTokens: reply.usage.inputTokens,
      outputTokens: reply.usage.outputTokens,
    })
    const shaped = shapeEstimate(reply.json)
    if (!shaped.ok) {
      console.warn('Estimation écartée', { reason: shaped.reason, stopReason: reply.stopReason })
      return unavailable()
    }
    return Response.json(shaped.answer)
  } catch (error) {
    console.error('Estimation en échec', { code: codeOf(error) })
    return unavailable()
  }
}
