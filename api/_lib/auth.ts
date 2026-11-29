import { createRemoteJWKSet, jwtVerify } from 'jose'

export type AuthenticatedUser = { userId: string }

type Verifier = (token: string) => Promise<AuthenticatedUser | null>

let verifier: Verifier | null = null

/**
 * Supabase signe les jetons de session avec une clé asymétrique (ES256) dont la partie
 * publique est publiée par le projet : on vérifie sans secret partagé, et sans appeler
 * l'API d'authentification à chaque requête (jose garde les clés en cache).
 */
function projectVerifier(): Verifier | null {
  if (verifier) return verifier

  // Même variable que le client : définie dans Vercel, visible aussi des fonctions.
  const url = process.env.VITE_SUPABASE_URL
  if (!url) {
    console.error('VITE_SUPABASE_URL manquante : toute requête est refusée.')
    return null
  }

  const issuer = `${url.replace(/\/+$/, '')}/auth/v1`
  const keys = createRemoteJWKSet(new URL(`${issuer}/.well-known/jwks.json`))

  verifier = async (token) => {
    try {
      const { payload } = await jwtVerify(token, keys, {
        issuer,
        audience: 'authenticated',
        algorithms: ['ES256', 'RS256'],
      })
      // Un jeton « anon » est valide mais ne désigne personne.
      if (payload.role !== 'authenticated' || !payload.sub) return null
      return { userId: payload.sub }
    } catch {
      return null
    }
  }
  return verifier
}

/**
 * Identifie l'appelant à partir de l'en-tête `Authorization: Bearer <jeton Supabase>`.
 * Renvoie `null` dès que quelque chose manque ou ne se vérifie pas : l'appelant doit alors
 * répondre 401 avant tout appel payant.
 */
export async function verifyRequest(req: Request): Promise<AuthenticatedUser | null> {
  const token = bearerToken(req)
  if (!token) return null

  const verify = projectVerifier()
  return verify ? verify(token) : null
}

/**
 * Jeton porté par l'en-tête `Authorization`, sans vérification : à n'utiliser qu'après
 * `verifyRequest`, pour interroger Supabase au nom de l'appelant (la RLS s'applique).
 */
export function bearerToken(req: Request): string | null {
  const match = /^Bearer\s+(\S+)$/i.exec(req.headers.get('authorization') ?? '')
  return match ? match[1] : null
}
