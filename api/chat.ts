import { z } from 'zod'
import type { ChatAnswer, ChatRequest } from '../src/features/chat/types.js'
import { callModel, type ModelReply } from './_lib/anthropic.js'
import { verifyRequest } from './_lib/auth.js'
import {
  CALORIES_REPLY,
  containsMedicalAdvice,
  HEALTH_REFERRAL,
  mentionsCalories,
  mentionsPainOrInjury,
} from './_lib/guards.js'
import { MAX_RATIONALE_LENGTH } from './_lib/schemas.js'

const ExerciseOptionSchema = z.object({
  slug: z.string().max(80),
  name: z.string().max(120),
  muscleGroup: z.string().max(80),
  equipment: z.string().max(80),
})

// Le corps est borné : le contexte utile au chat tient en quelques lignes, rien de plus ne part.
const RequestSchema = z.object({
  message: z.string().trim().min(1).max(1000),
  history: z
    .array(z.object({ role: z.enum(['user', 'assistant']), content: z.string().min(1).max(4000) }))
    .max(20)
    .default([]),
  context: z.discriminatedUnion('kind', [
    z.object({
      kind: z.literal('session'),
      day: z.iso.date(),
      sessionName: z.string().max(120).nullable(),
      exercise: ExerciseOptionSchema.extend({
        alternatives: z.array(ExerciseOptionSchema).max(20),
      }).nullable(),
    }),
    z.object({
      kind: z.literal('proposal'),
      proposal: z.object({
        kind: z.enum(['load', 'volume', 'protein_target', 'exercise_swap']),
        title: z.string().max(200),
        rationale: z.string().max(MAX_RATIONALE_LENGTH),
      }),
    }),
  ]),
})

/** Ce que le modèle doit renvoyer ; tout le reste est vérifié ici, pas cru sur parole. */
const OutputSchema = z.object({
  reply: z.string(),
  replacementSlug: z.string().nullable(),
  action: z.enum(['none', 'declare_deviation', 'declare_missed_session']),
  missedReason: z.string().nullable(),
})

const RULES = `Vous êtes l’assistant de séance de Brayan, qui reprend la musculation en salle après une longue pause, avec un objectif de perte de poids en gardant le muscle. Il vous écrit debout entre deux séries : répondez en français, en le vouvoyant, en une à trois phrases courtes.

Vous servez à trois choses, et seulement à elles :
1. Proposer un exercice de remplacement quand une machine est prise ou indisponible. Choisissez uniquement dans la liste « Remplaçants possibles » du contexte et mettez son identifiant dans replacementSlug. Sans liste, ou si rien ne convient, dites-le et laissez replacementSlug à null.
2. Prendre note d’un écart alimentaire : action "declare_deviation". L’application demandera confirmation à Brayan : présentez-le comme une proposition, sans dire que c’est déjà enregistré.
3. Prendre note de la séance du jour comme manquée : action "declare_missed_session", avec le motif dans missedReason s’il en donne un. Même règle : c’est une proposition à confirmer.
Dans tous les autres cas, action vaut "none" et replacementSlug null. Pour une demande hors de ces trois usages, dites simplement que vous ne savez pas faire.

Ne donnez jamais de conseil médical, de diagnostic, ni de conseil sur un médicament ou un complément. Si Brayan évoque une douleur ou une blessure, renvoyez-le vers un professionnel de santé, sans rien ajouter.`

const PROPOSAL_RULES = `Vous êtes le coach de Brayan, qui reprend la musculation en salle pour perdre du poids en gardant son muscle. Il discute avec vous une proposition d’ajustement issue de son bilan hebdomadaire. Expliquez-la et répondez à ses questions en vous appuyant sur son raisonnement ; si une objection de Brayan est fondée, dites-le franchement. Vous ne pouvez ni modifier la proposition ni l’appliquer : il l’acceptera ou la refusera lui-même dans l’écran du bilan. Répondez en français, en le vouvoyant, en quelques phrases. Mettez toujours action à "none" et replacementSlug à null.

Ne donnez jamais de conseil médical, de diagnostic, ni de conseil sur un médicament ou un complément. Si Brayan évoque une douleur ou une blessure, renvoyez-le vers un professionnel de santé, sans rien ajouter.`

const FALLBACK = 'Je n’ai pas bien compris. Pouvez-vous reformuler ?'
const NO_SESSION_TODAY = 'Aucune séance n’est au programme aujourd’hui : il n’y a rien à déclarer.'

const answer = (reply: string): ChatAnswer => ({
  reply,
  replacement: null,
  action: 'none',
  missedReason: null,
})

type Context = ChatRequest['context']
type SessionContext = Extract<Context, { kind: 'session' }>

function formatDay(day: string): string {
  return new Intl.DateTimeFormat('fr-FR', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(`${day}T12:00:00Z`))
}

/** Contexte compact : la séance, l'exercice et ses remplaçants — jamais l'historique des données. */
function systemPrompt(context: Context): string {
  if (context.kind === 'proposal') {
    const { title, rationale } = context.proposal
    return [
      PROPOSAL_RULES,
      '',
      'Proposition discutée :',
      `- ${title}`,
      `- Raisonnement : ${rationale}`,
    ].join('\n')
  }
  const lines = [
    RULES,
    '',
    'Contexte :',
    `- Aujourd’hui : ${formatDay(context.day)}.`,
    context.sessionName
      ? `- Séance du jour : ${context.sessionName}.`
      : '- Pas de séance au programme aujourd’hui.',
  ]
  const { exercise } = context
  if (exercise) {
    lines.push(`- Exercice concerné : ${exercise.name} (${exercise.muscleGroup}, ${exercise.equipment}).`)
    if (exercise.alternatives.length > 0) {
      lines.push(
        '- Remplaçants possibles (identifiant : nom, matériel) :',
        ...exercise.alternatives.map((option) => `  - ${option.slug} : ${option.name}, ${option.equipment}`),
      )
    } else {
      lines.push('- Aucun remplaçant n’est prévu dans le catalogue pour cet exercice.')
    }
  }
  return lines.join('\n')
}

function listedReplacements(context: SessionContext): string {
  const { exercise } = context
  if (!exercise || exercise.alternatives.length === 0) {
    return 'Je n’ai pas de remplaçant prévu pour cet exercice dans le catalogue.'
  }
  const names = exercise.alternatives.map((option) => `${option.name} (${option.equipment.toLowerCase()})`)
  return `Remplaçants prévus pour ${exercise.name.toLowerCase()} : ${names.join(', ')}.`
}

/** Passe la sortie du modèle aux garde-fous avant qu'elle n'atteigne l'écran. */
function interpret(reply: ModelReply, context: Context): ChatAnswer {
  const parsed = OutputSchema.safeParse(reply.json)
  if (!parsed.success) {
    console.warn('Sortie du chat écartée', { stopReason: reply.stopReason })
    return answer(FALLBACK)
  }
  const output = parsed.data

  if (containsMedicalAdvice(output.reply)) return answer(HEALTH_REFERRAL)
  if (mentionsCalories(output.reply)) return answer(CALORIES_REPLY)

  // Sur une proposition, on discute seulement : ni remplaçant ni déclaration.
  if (context.kind === 'proposal') return answer(output.reply)

  if (output.replacementSlug !== null) {
    const replacement = context.exercise?.alternatives.find(
      (option) => option.slug === output.replacementSlug,
    )
    // Un exercice inventé, ou pris hors de la liste, ne s'affiche jamais.
    if (!replacement) return answer(listedReplacements(context))
    return { ...answer(output.reply), replacement }
  }

  if (output.action === 'declare_missed_session') {
    if (context.sessionName === null) return answer(NO_SESSION_TODAY)
    return { ...answer(output.reply), action: output.action, missedReason: output.missedReason }
  }

  return { ...answer(output.reply), action: output.action }
}

export async function POST(request: Request): Promise<Response> {
  // Avant toute lecture du corps et tout appel payant : sans jeton valide, rien ne part.
  const user = await verifyRequest(request)
  if (!user) return Response.json({ error: 'Authentification requise.' }, { status: 401 })

  const parsed = RequestSchema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return Response.json({ error: 'Requête invalide.' }, { status: 400 })
  const { message, history, context } = parsed.data

  // Détectée avant le modèle : une douleur n'est jamais soumise à l'IA, ni dans le message,
  // ni plus tôt dans la conversation (« du coup je fais quoi à la place ? »).
  const painMentioned = [message, ...history.filter((turn) => turn.role === 'user').map((turn) => turn.content)]
    .some(mentionsPainOrInjury)
  if (painMentioned) return Response.json(answer(HEALTH_REFERRAL))

  // L'API exige que la conversation commence par un message de l'utilisateur.
  const firstUserTurn = history.findIndex((turn) => turn.role === 'user')
  const earlier = firstUserTurn === -1 ? [] : history.slice(firstUserTurn)

  try {
    const reply = await callModel('fast', {
      system: systemPrompt(context),
      messages: [...earlier, { role: 'user', content: message }],
      schema: OutputSchema,
    })
    return Response.json(interpret(reply, context))
  } catch (error) {
    console.error('Appel au modèle en échec', error)
    return Response.json({ error: 'Assistant indisponible pour le moment.' }, { status: 502 })
  }
}
