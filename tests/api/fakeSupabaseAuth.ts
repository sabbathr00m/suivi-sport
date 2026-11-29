import { exportJWK, generateKeyPair, SignJWT, type JWTPayload } from 'jose'
import { vi } from 'vitest'

export const SUPABASE_URL = 'https://projet-test.supabase.co'
export const ISSUER = `${SUPABASE_URL}/auth/v1`
export const USER_ID = '7d0c2b8e-4a51-4f7e-9b1a-2f3c4d5e6f70'

type Signer = Awaited<ReturnType<typeof generateKeyPair>>['privateKey']

export type TokenOptions = {
  claims?: JWTPayload
  key?: Signer
  issuer?: string
  audience?: string
  /** Expiration en secondes depuis l'époque Unix ; une heure plus tard par défaut. */
  expiresAt?: number
  subject?: string | null
}

/**
 * Faux projet Supabase : une paire de clés ES256 et son JWKS, servi à la place du vrai
 * en remplaçant `fetch`. Tout autre appel réseau fait échouer le test.
 */
export async function fakeSupabaseAuth() {
  const { publicKey, privateKey } = await generateKeyPair('ES256')
  const jwk = { ...(await exportJWK(publicKey)), kid: 'cle-test', alg: 'ES256', use: 'sig' }

  vi.stubEnv('VITE_SUPABASE_URL', SUPABASE_URL)
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string | URL | Request) => {
      const url = input instanceof Request ? input.url : String(input)
      if (url === `${ISSUER}/.well-known/jwks.json`) return Response.json({ keys: [jwk] })
      throw new Error(`Appel réseau inattendu : ${url}`)
    }),
  )

  /** Jeton de session tel que Supabase l'émet ; chaque option remplace la valeur par défaut. */
  async function sign(options: TokenOptions = {}) {
    const jwt = new SignJWT({ role: 'authenticated', ...options.claims })
      .setProtectedHeader({ alg: 'ES256', kid: 'cle-test' })
      .setIssuer(options.issuer ?? ISSUER)
      .setAudience(options.audience ?? 'authenticated')
      .setIssuedAt()
      .setExpirationTime(options.expiresAt ?? Math.floor(Date.now() / 1000) + 3600)
    if (options.subject !== null) jwt.setSubject(options.subject ?? USER_ID)
    return jwt.sign(options.key ?? privateKey)
  }

  return { sign }
}

/** Autre paire de clés : un jeton signé avec elle n'est pas de Supabase. */
export async function foreignKey(): Promise<Signer> {
  return (await generateKeyPair('ES256')).privateKey
}

/** Requête POST JSON vers un endpoint, avec ou sans en-tête Authorization. */
export function post(path: string, body: unknown, authorization?: string) {
  const headers = new Headers({ 'content-type': 'application/json' })
  if (authorization !== undefined) headers.set('authorization', authorization)
  return new Request(`http://localhost${path}`, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  })
}
