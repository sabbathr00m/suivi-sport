import { z } from 'zod'
import type { ChatAnswer, ChatRequest } from '../src/features/chat/types.js'
import { parisClock, parisDay } from '../src/lib/domain/week.js'
import { formatHourMinute } from '../src/lib/format.js'
import { callModel, type ModelReply, type ModelRequest, type Tier } from './_lib/anthropic.js'
import { bearerToken, verifyRequest } from './_lib/auth.js'
import { describeCoach } from './_lib/coachContext.js'
import { supabaseCoachStore } from './_lib/coachStore.js'
import { codeOf } from './_lib/errors.js'
import { COACH_SHEET } from './_lib/expertise.js'
import {
  CALORIES_REPLY,
  containsMedicalAdvice,
  givesCalorieNumbers,
  HEALTH_REFERRAL,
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
  action: z.enum(['none', 'declare_deviation']),
})

const ROLE = `Vous êtes le coach de Brayan dans son application de suivi. Brayan reprend la musculation après une longue pause et s’entraîne à la maison, avec un haltère réglable et le poids du corps, pour perdre du poids en gardant son muscle. Répondez en français, en le vouvoyant.

Vous répondez à toutes ses questions de musculation, de nutrition, de perte de poids et de récupération, et à celles sur ses propres chiffres, avec la fiche d’expert et ses données ci-dessous. Deux gestes sont aussi à votre portée :
1. Proposer un exercice de remplacement quand un mouvement le gêne, sans douleur, ou que le matériel manque. Choisissez uniquement dans la liste « Remplaçants possibles » du contexte et mettez son identifiant dans replacementSlug. Sans liste, ou si rien ne convient, dites-le et laissez replacementSlug à null.
2. Prendre note d’un écart alimentaire : action "declare_deviation". L’application demandera confirmation à Brayan : présentez-le comme une proposition, sans dire que c’est déjà enregistré.
Dans tous les autres cas, action vaut "none" et replacementSlug null.

Écrivez du texte simple, sans titre ni gras. Pour un menu, une liste de courses ou des étapes, mettez un élément par ligne, en commençant la ligne par « - » (ou par « 1. », « 2. » pour des étapes) : l’écran en fait une liste. Sinon, écrivez des phrases.

Le dernier message de Brayan se termine par une note de l’application : la date du jour et l’heure qu’il est à Paris. Servez-vous-en pour situer ses repas dans sa journée, sans les lui rappeler à chaque réponse. Un repas noté sans heure n’a pas d’heure connue : ne la devinez pas.

Les chiffres de la montre servent à doser l’entraînement : une fréquence cardiaque au repos en hausse ou une variabilité en baisse se lisent seulement comme une récupération moins bonne, jamais comme un symptôme. Les valeurs marquées « provisoire » de la journée en cours, tirées de quelques mesures, ne se comparent pas aux moyennes des journées finies.`

/** Partie fixe des consignes, en tête de chaque requête : c'est elle que le cache relit. */
const STABLE_RULES = `${ROLE}\n\n${COACH_SHEET}`

const IN_SESSION = 'Brayan vous écrit en pleine séance, entre deux séries : une à trois phrases courtes.'
const ELSEWHERE =
  'Allez droit au but : cinq phrases au plus, ou une courte liste quand Brayan demande un menu, des courses ou des étapes.'
const ON_PROPOSAL = `Brayan discute une proposition d’ajustement issue de son bilan hebdomadaire. Expliquez-la en vous appuyant sur son raisonnement et sur ses données ; si une objection de Brayan est fondée, dites-le franchement. Vous ne pouvez ni modifier la proposition ni l’appliquer : il l’acceptera ou la refusera lui-même dans l’écran du bilan. Mettez toujours action à "none" et replacementSlug à null. Cinq phrases au plus.`

const DATA_UNAVAILABLE =
  'Les données de Brayan sont indisponibles pour cette question : ne citez aucun de ses chiffres, et dites-le-lui s’il en demande.'

const FALLBACK = 'Je n’ai pas bien compris. Pouvez-vous reformuler ?'

const answer = (reply: string): ChatAnswer => ({ reply, replacement: null, action: 'none' })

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

/**
 * D'où Brayan écrit : en séance sur un exercice, depuis Aujourd'hui, ou sur une proposition.
 * « Aujourd'hui » est le jour de Paris du serveur, le même que celui des données ; l'écran peut
 * encore montrer la veille juste après minuit, et le prompt le dit (heure des repas, 11/12/2026).
 */
function contextSection(context: Context, today: string): string {
  if (context.kind === 'proposal') {
    const { title, rationale } = context.proposal
    return [ON_PROPOSAL, '', 'Proposition discutée :', `- ${title}`, `- Raisonnement : ${rationale}`].join('\n')
  }
  // L'écran choisit la séance d'après SA journée : restée sur la veille après minuit, la séance
  // commencée se rattache à ce jour-là, pas à aujourd'hui (relecture du lot 1, 11/12/2026).
  const startedOn = context.day === today ? 'aujourd’hui' : `le ${formatDay(context.day)}`
  const lines = [
    context.exercise ? IN_SESSION : ELSEWHERE,
    '',
    'Contexte :',
    `- Aujourd’hui : ${formatDay(today)}.`,
    ...(context.day === today
      ? []
      : [`- L’écran de Brayan montre la journée du ${formatDay(context.day)}, pas celle d’aujourd’hui.`]),
    // Séance suivante (30/11/2026) : celle commencée ce jour-là, même terminée, sinon la prochaine
    // dans l'ordre du programme ; les séances ne sont plus attachées à des jours.
    context.sessionName
      ? `- Séance du programme : ${context.sessionName} (celle commencée ${startedOn}, sinon la prochaine à faire).`
      : '- Aucune séance du programme indiquée.',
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

/** Consignes fixes d'abord (mises en cache), puis l'endroit d'où il écrit, puis ses données. */
function systemPrompt(context: Context, today: string, data: string): string {
  return [STABLE_RULES, contextSection(context, today), data].join('\n\n')
}

/** En séance, sur un exercice, la vitesse prime ; ailleurs, le modèle plus capable répond. */
function tierFor(context: Context): Tier {
  return context.kind === 'session' && context.exercise !== null ? 'fast' : 'expert'
}

/** Ses données du moment, lues avec son jeton ; sans elles, le coach répond quand même, prévenu. */
async function coachData(token: string, today: string): Promise<string> {
  try {
    return describeCoach(await supabaseCoachStore(token).loadSnapshot(today))
  } catch (error) {
    // Jamais l'erreur entière : une erreur Postgres peut citer des valeurs mesurées.
    console.error('Données du coach illisibles', { code: codeOf(error) })
    return DATA_UNAVAILABLE
  }
}

type Turn = ModelRequest['messages'][number]

/** Note de l'application à la fin du dernier message : la date et l'heure de Paris, à la minute. */
function clockNote(now: Date): string {
  return `[Ajouté par l’application : nous sommes le ${formatDay(parisDay(now))}, il est ${formatHourMinute(parisClock(now))} à Paris.]`
}

/**
 * Le message de Brayan, puis la note d'heure (heure des repas, 11/12/2026). L'heure change à chaque
 * minute : elle vient après le point de cache posé sur le message, et les consignes n'en portent
 * aucune. Au tour suivant, ce message revient dans l'historique sans sa note, en un bloc de texte
 * identique : consignes et conversation se relisent depuis le cache.
 *
 * Un message « system » en cours de conversation porterait la note aussi bien, avec le même profil de
 * cache ; la note reste dans le tour de Brayan, sans cas de repli à prévoir si un modèle refusait
 * ce canal. Brayan pourrait l'imiter, mais il est le seul utilisateur et n'y a aucun intérêt.
 */
function lastTurn(message: string, now: Date): Turn {
  return {
    role: 'user',
    content: [
      { type: 'text', text: message, cache_control: { type: 'ephemeral' } },
      { type: 'text', text: clockNote(now) },
    ],
  }
}

/** Un message déjà échangé ; ceux de Brayan en bloc de texte, comme son dernier message mis en cache. */
function pastTurn(turn: { role: 'user' | 'assistant'; content: string }): Turn {
  return turn.role === 'user' ? { role: 'user', content: [{ type: 'text', text: turn.content }] } : turn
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
  // Expliquer le déficit calorique est permis ; le chiffrer, non (décision du 30/11/2026).
  if (givesCalorieNumbers(output.reply)) return answer(CALORIES_REPLY)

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

  return { ...answer(output.reply), action: output.action }
}

export async function POST(request: Request): Promise<Response> {
  // Avant toute lecture du corps et tout appel payant : sans jeton valide, rien ne part.
  const user = await verifyRequest(request)
  const token = bearerToken(request)
  if (!user || !token) return Response.json({ error: 'Authentification requise.' }, { status: 401 })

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
  // Un seul instant pour le jour des données, celui du contexte et l'heure de la note.
  const now = new Date()
  const today = parisDay(now)
  const data = await coachData(token, today)

  try {
    const reply = await callModel(tierFor(context), {
      system: systemPrompt(context, today, data),
      messages: [...earlier.map(pastTurn), lastTurn(message, now)],
      schema: OutputSchema,
      cache: true,
    })
    return Response.json(interpret(reply, context))
  } catch (error) {
    console.error('Appel au modèle en échec', error)
    return Response.json({ error: 'Assistant indisponible pour le moment.' }, { status: 502 })
  }
}
