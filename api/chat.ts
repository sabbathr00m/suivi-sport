import { callModel } from './_lib/anthropic.js'
import { verifyRequest } from './_lib/auth.js'

const SYSTEM = [
  'Tu es l’assistant de séance de Brayan, qui reprend la musculation en salle.',
  'Réponds en français, en deux ou trois phrases, sans jargon.',
].join('\n')

export async function POST(request: Request): Promise<Response> {
  // Avant toute lecture du corps et tout appel payant : sans jeton valide, rien ne part.
  const user = await verifyRequest(request)
  if (!user) return Response.json({ error: 'Authentification requise.' }, { status: 401 })

  const body: unknown = await request.json().catch(() => null)
  const message =
    body !== null && typeof body === 'object' && 'message' in body && typeof body.message === 'string'
      ? body.message.trim()
      : ''
  if (!message) return Response.json({ error: 'Message manquant.' }, { status: 400 })

  try {
    const reply = await callModel('fast', {
      system: SYSTEM,
      messages: [{ role: 'user', content: message }],
    })
    return Response.json({ reply: reply.text })
  } catch (error) {
    console.error('Appel au modèle en échec', error)
    return Response.json({ error: 'Assistant indisponible pour le moment.' }, { status: 502 })
  }
}
