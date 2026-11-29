/**
 * Garde-fous de la spec (§10), appliqués en code : une consigne dans le prompt n'est pas
 * une garantie, ces fonctions si.
 */

/** Réponse unique à toute question de santé : un renvoi, sans diagnostic ni traitement. */
export const HEALTH_REFERRAL =
  'Je ne peux pas évaluer une douleur ou une blessure, et je ne donne pas de conseil médical. ' +
  'Parlez-en à un professionnel de santé : médecin ou kinésithérapeute. ' +
  'En attendant, arrêtez l’exercice qui fait mal.'

/** Minuscules, sans accents, apostrophes droites : la recherche ne dépend pas de la frappe. */
function normalize(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[’‘`´]/g, "'")
    .toLowerCase()
}

const PAIN = [
  /\bdouleurs?\b/,
  /\bdouloureu(x|se|ses)\b/,
  // « j'ai mal », « j ai très mal »… mais pas « pas mal » ni « mal dormi ».
  /\bj'?\s?ai\s+(tres\s+|un\s+peu\s+|trop\s+|vraiment\s+)?mal\b/,
  /\bmal\s+(au|aux|a\s+la|a\s+l'|a\s+mon|a\s+ma|a\s+mes|dans)\b/,
  /\bfai(t|s)\s+mal\b/,
  /\bfont\s+mal\b/,
  /\bblesse(e|s|es)?\b/,
  /\bblessures?\b/,
  /\b(tendinite|entorse|foulure|dechirure|elongation|claquage|contracture|lumbago|sciatique|hernie|luxation|fracture|inflammation)s?\b/,
  /\bgonfle(e|es|s|ment)?\b/,
]

/** Vrai si le message parle d'une douleur ou d'une blessure (spec §10). */
export function mentionsPainOrInjury(message: string): boolean {
  const text = normalize(message)
  return PAIN.some((pattern) => pattern.test(text))
}

const MEDICAL = [
  /\bmedicaments?\b/,
  /\b(ibuprofene|paracetamol|aspirine|codeine|tramadol|cortisone)\b/,
  /\banti-?inflammatoires?\b/,
  /\b(antidouleurs?|antalgiques?|corticoides?)\b/,
  /\b(infiltrations?|posologie|ordonnance|comprimes?|gelules?)\b/,
  /\b\d+\s?mg\b/,
  /\bdiagnosti/,
]

/** Vrai si un texte produit par le modèle s'aventure sur le terrain médical ou pharmacologique. */
export function containsMedicalAdvice(text: string): boolean {
  const normalized = normalize(text)
  return MEDICAL.some((pattern) => pattern.test(normalized))
}
