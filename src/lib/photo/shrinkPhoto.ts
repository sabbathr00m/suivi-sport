/**
 * Réduction d'une photo sur le téléphone, avant l'envoi (conception de la photo de repas, §9.2) :
 * une photo d'iPhone dépasse les 4,5 Mo d'une requête Vercel. Ramenée à 1 568 px et réencodée en
 * JPEG, elle pèse quelques centaines de ko, assez pour reconnaître les aliments.
 */
export const MAX_PHOTO_SIDE = 1568
export const PHOTO_QUALITY = 0.85

/** Dimensions ramenées dans un carré de `max` pixels, proportions gardées ; une petite photo ne grandit pas. */
export function fitWithin(width: number, height: number, max = MAX_PHOTO_SIDE): { width: number; height: number } {
  const scale = Math.min(1, max / Math.max(width, height))
  return { width: Math.round(width * scale), height: Math.round(height * scale) }
}

function toBase64(bytes: Uint8Array): string {
  let binary = ''
  // Par tranches : `String.fromCharCode` refuse des millions d'arguments d'un coup.
  for (let start = 0; start < bytes.length; start += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(start, start + 0x8000))
  }
  return btoa(binary)
}

/**
 * Décode la photo (orientation de l'appareil comprise), la réduit et la réencode en JPEG, quel
 * que soit son format d'origine. Renvoie le corps attendu par `/api/meal-photo`, sans préfixe `data:`.
 */
export async function shrinkPhoto(file: Blob): Promise<{ image: string; mediaType: 'image/jpeg' }> {
  let bitmap: ImageBitmap
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' })
  } catch {
    throw new Error('Cette photo ne peut pas être lue.')
  }
  const { width, height } = fitWithin(bitmap.width, bitmap.height)
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const context = canvas.getContext('2d')
  if (!context) throw new Error('Cette photo ne peut pas être lue.')
  context.drawImage(bitmap, 0, 0, width, height)
  bitmap.close()

  const blob = await new Promise<Blob>((resolve, reject) =>
    canvas.toBlob(
      (result) => (result ? resolve(result) : reject(new Error('Cette photo ne peut pas être lue.'))),
      'image/jpeg',
      PHOTO_QUALITY,
    ),
  )
  return { image: toBase64(new Uint8Array(await blob.arrayBuffer())), mediaType: 'image/jpeg' }
}
