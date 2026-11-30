import Anthropic from '@anthropic-ai/sdk'
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod'
import type { ZodType } from 'zod'

export type Tier = 'fast' | 'expert' | 'deep'

type Route = {
  model: string
  maxTokens: number
  effort: 'low' | 'medium'
  timeoutMs: number
  maxRetries: number
}

/**
 * Routage des modèles (spec §7.6 et §12, choix de Brayan du 30 novembre 2026) :
 * - fast : un Haiku pour le chat en séance, entre deux séries, où la vitesse compte ;
 * - expert : un Sonnet pour les questions posées hors séance (Aujourd'hui, une proposition) ;
 * - deep : un Opus pour le bilan hebdomadaire, qui propose de changer le programme.
 * Identifiants vérifiés le 30 novembre 2026 : ils évoluent, ne les changer qu'ici.
 *
 * Une fonction Vercel s'arrête à 300 s : délai × (1 + nouvelles tentatives) doit tenir
 * dessous, sinon la génération est facturée sans que rien ne soit enregistré. Le bilan ne
 * retente donc pas ; le chat, court, retente une fois.
 */
const ROUTES: Record<Tier, Route> = {
  fast: { model: 'claude-haiku-5-5', maxTokens: 4_000, effort: 'low', timeoutMs: 30_000, maxRetries: 1 },
  expert: { model: 'claude-sonnet-5-5', maxTokens: 8_000, effort: 'low', timeoutMs: 60_000, maxRetries: 1 },
  deep: { model: 'claude-opus-5-5', maxTokens: 16_000, effort: 'medium', timeoutMs: 200_000, maxRetries: 0 },
}

export type ModelRequest = {
  system: string
  messages: Anthropic.MessageParam[]
  /** Sortie JSON contrainte par ce schéma. La validation reste à faire par l'appelant. */
  schema?: ZodType
  /**
   * Met en cache le début de la requête (consignes, fiche d'expert, messages précédents) :
   * le message suivant d'une même conversation, dans les cinq minutes, le relit pour un
   * dixième (Haiku) à un vingtième (Sonnet, Opus) du prix.
   */
  cache?: boolean
}

export type ModelReply = {
  text: string
  /** JSON décodé si un schéma est demandé et que la réponse est allée à son terme, sinon `undefined`. */
  json: unknown
  stopReason: string | null
  usage: { inputTokens: number; outputTokens: number }
  model: string
}

/**
 * Appelle l'API Anthropic côté serveur. La clé ne vit que dans les variables
 * d'environnement de Vercel : elle n'atteint jamais le navigateur.
 */
export async function callModel(tier: Tier, request: ModelRequest): Promise<ModelReply> {
  const apiKey = process.env.ANTHROPIC_API_KEY
  if (!apiKey) {
    throw new Error('ANTHROPIC_API_KEY manquante dans les variables d’environnement du serveur.')
  }

  const route = ROUTES[tier]
  const client = new Anthropic({ apiKey, timeout: route.timeoutMs, maxRetries: route.maxRetries })
  const response = await client.messages.create({
    model: route.model,
    max_tokens: route.maxTokens,
    system: request.system,
    messages: request.messages,
    ...(request.cache ? { cache_control: { type: 'ephemeral' as const } } : {}),
    output_config: {
      effort: route.effort,
      ...(request.schema ? { format: zodOutputFormat(request.schema) } : {}),
    },
  })

  const text = response.content
    .flatMap((block) => (block.type === 'text' ? [block.text] : []))
    .join('')

  return {
    text,
    // Tronquée, refusée ou interrompue, une sortie n'est jamais prise pour du JSON valide.
    json: request.schema && response.stop_reason === 'end_turn' ? parseJson(text) : undefined,
    stopReason: response.stop_reason,
    usage: { inputTokens: response.usage.input_tokens, outputTokens: response.usage.output_tokens },
    model: response.model,
  }
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return undefined
  }
}
