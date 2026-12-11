import { createHash, timingSafeEqual } from 'node:crypto'
import { fromHealthAutoExport } from './_lib/healthAutoExport.js'
import { supabaseHealthStore } from './_lib/healthStore.js'

const sha256 = (value: string) => createHash('sha256').update(value).digest()

/**
 * Jeton de l'en-tête `Authorization: Bearer …` contre HEALTH_INGEST_TOKEN. Les espaces de bord
 * (un collage maladroit) sont ignorés. Comparaison à temps constant, sur des empreintes de
 * même longueur. Sans jeton attendu, rien n'est reconnu.
 */
export function tokenMatches(authorization: string | null, expected: string | undefined): boolean {
  const wanted = expected?.trim()
  if (!wanted || !authorization) return false
  const given = /^Bearer\s+(.+)$/i.exec(authorization.trim())?.[1]?.trim()
  if (!given) return false
  return timingSafeEqual(sha256(given), sha256(wanted))
}

function codeOf(error: unknown): string | null {
  if (error !== null && typeof error === 'object' && 'code' in error && typeof error.code === 'string') {
    return error.code
  }
  return null
}

export async function POST(request: Request): Promise<Response> {
  // Avant toute lecture du corps : sans jeton valide, rien n'est analysé ni écrit.
  const expected = process.env.HEALTH_INGEST_TOKEN
  if (!expected?.trim()) console.error('Réception santé refusée : HEALTH_INGEST_TOKEN manquante.')
  if (!tokenMatches(request.headers.get('authorization'), expected)) {
    return Response.json({ error: 'Authentification requise.' }, { status: 401 })
  }

  const payload: unknown = await request.json().catch(() => null)
  const batch = fromHealthAutoExport(payload)
  if (!batch) return Response.json({ error: 'Envoi invalide.' }, { status: 400 })

  const { daily, nights, workouts, weighIns, ignored } = batch
  try {
    const store = supabaseHealthStore()
    if (daily.length > 0) await store.upsertDaily(daily)
    if (nights.length > 0) await store.upsertNights(nights)
    if (workouts.length > 0) await store.upsertWorkouts(workouts)
    if (weighIns.length > 0) await store.upsertWeighIns(weighIns)
    // Un envoi de pesées seules garde days = 0 : il ne compte pas comme synchro de la montre.
    await store.recordSync({
      automation: request.headers.get('automation-name'),
      days: daily.length,
      nights: nights.length,
      workouts: workouts.length,
      weighIns: weighIns.length,
      ignored,
    })
  } catch (error) {
    // Jamais le message : une erreur Postgres peut citer la ligne refusée, donc des valeurs mesurées.
    console.error('Réception santé en échec', { code: codeOf(error) })
    return Response.json({ error: 'Réception indisponible pour le moment.' }, { status: 502 })
  }

  // Des nombres et des noms, jamais une valeur mesurée.
  const received = { days: daily.length, nights: nights.length, workouts: workouts.length, weighIns: weighIns.length }
  console.info('Envoi santé reçu', { ...received, ignored })
  return Response.json({ received, ignored })
}
