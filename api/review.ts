import { formatNumber, formatSigned } from '../src/lib/format.js'
import { isExpired, proposalKey, silencedKeys, type ProposalRecord } from '../src/lib/domain/proposals.js'
import { MIN_MEASURED_DAYS, SHORT_NIGHT_HOURS, type HealthStats } from '../src/lib/domain/health.js'
import { RECOVERY_SIGNALS, TRIGGER_SIGNALS, type Signal } from '../src/lib/domain/signals.js'
import { addDays, parisDay } from '../src/lib/domain/week.js'
import { hasData, reviewPeriod, type WeekStats } from '../src/lib/domain/weeklyReview.js'
import { callModel, type ModelReply } from './_lib/anthropic.js'
import { bearerToken, verifyRequest } from './_lib/auth.js'
import { describeEquipment } from './_lib/coachContext.js'
import { COMMENTARY_MAX_LENGTH, keepCommentary } from './_lib/commentary.js'
import { codeOf } from './_lib/errors.js'
import { COACH_SHEET } from './_lib/expertise.js'
import {
  applyGuards,
  BEGINNER_PERIOD_DAYS,
  PROGRAM_CHANGE_MIN_DAYS,
  PROTEIN_FLOOR_G,
  recoveryGuard,
  swapCandidates,
  tempoPlateauGuard,
  type GuardContext,
} from './_lib/guards.js'
import { supabaseReviewStore, type DiscardedProposal } from './_lib/reviewStore.js'
import {
  MAX_PROPOSALS,
  ProposalSchema,
  ReviewOutputSchema,
  ReviewRequestSchema,
  type Proposal,
} from './_lib/schemas.js'

const RULES = `Bilan hebdomadaire. Vous êtes le coach de Brayan, qui reprend la musculation à la maison, avec un haltère réglable et le poids du corps, pour perdre du poids en gardant son muscle. Chaque semaine, l’application calcule des signaux à partir de ses données : ils sont exacts, ne les recalculez pas. Votre rôle est de commenter la semaine, d’interpréter les signaux et de proposer au plus trois ajustements, ou aucun si rien ne le justifie, en vous appuyant sur la fiche d’expert ci-dessus. Brayan acceptera ou refusera chacun.

Forme d’une proposition :
- kind "load" : nouvelle charge de travail d’un exercice, dans change.loadKg. Pour débloquer une stagnation, une baisse d’environ 10 % pour remonter est souvent plus utile qu’une hausse. Pour un exercice à l’haltère, la charge est l’une des charges possibles de l’haltère, données avec le programme : un palier plus bas plutôt que 10 %.
- kind "volume" : nouvelles séries et répétitions cibles, dans change.sets et change.reps (des secondes pour un gainage). change.reps est le haut de la fourchette ; le bas suit en gardant le même écart.
- Haltère au maximum (signal « Haltère au maximum ») : la charge ne peut plus monter, l’exercice progresse par le volume. Proposez un "volume" sur cet exercice : le haut de la fourchette relevé de 4 ou 5 répétitions (30 au plus), séries inchangées ; quand il est déjà à 25 ou plus, une série de plus (6 au plus), répétitions inchangées.
- Une stagnation à la charge la plus lourde de l’haltère, déjà validée (le signal le précise), vient de la descente lente demandée ensuite, ou d’une hausse de volume encore à digérer : ne proposez ni charge plus basse, qui effacerait cette consigne de l’écran, ni volume, qui alourdirait une cible déjà manquée. Rien sur cet exercice : les répétitions reviennent de séance en séance.
- kind "protein_target" : nouvelle cible quotidienne de protéines en grammes, dans change.grams, avec target "protein".
- kind "exercise_swap" : remplacer un exercice par l’un de ses remplaçants permis, dans change.replacementSlug.
- target : l’identifiant d’un exercice du programme actif, ou "protein".
- rationale : deux à quatre phrases qui s’appuient sur les chiffres fournis et les citent, en vouvoyant Brayan.

Commentaire de la semaine (champ commentary, une chaîne par phrase) :
- Deux à quatre phrases, de ${COMMENTARY_MAX_LENGTH} caractères au plus ; chacune cite au moins un chiffre fourni.
- Reliez entraînement, protéines, poids et montre quand les données s’y prêtent.
- Les séances se font n’importe quel jour, dans l’ordre du programme : jugez-les au nombre fait dans la semaine face à son objectif, jamais à des jours prévus.
- Jamais le mot « calorie » : vous n’avez aucune donnée de calories. Si besoin, parlez de déficit énergétique.
- Aucune conclusion médicale : une fréquence cardiaque au repos en hausse ou une variabilité en baisse se lit seulement comme une récupération moins bonne.
- Des données incomplètes se signalent, elles ne s’interprètent pas.

Règles vérifiées par l’application, qui écartera toute proposition contraire :
- Le programme ne change pas plus d’une fois toutes les deux semaines.
- La cible de protéines ne descend jamais sous ${PROTEIN_FLOOR_G} g par jour.
- Une charge ne varie pas de plus de 20 % d’un coup. Pour un exercice à l’haltère dont les charges possibles sont données, la règle des 20 % est remplacée par celle-ci : la charge proposée est l’une de ces charges, au plus un palier au-dessus ou au-dessous de la dernière.
- Pas de remplacement d’exercice pendant les trois premiers mois.
- Rien sur les calories ; aucun conseil médical, aucun médicament ni complément alimentaire.`

const fr = (value: number, digits = 1) => formatNumber(value, digits)

function longDay(day: string): string {
  return new Intl.DateTimeFormat('fr-FR', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(`${day}T12:00:00Z`))
}

/**
 * Consignes du jour : la fiche d'expert commune avec l'assistant, puis le rôle du bilan et ce
 * que les garde-fous refuseront de toute façon, dit au modèle.
 */
function systemPrompt(guard: GuardContext, history: ProposalRecord[], signals: Signal[]): string {
  const lines = [COACH_SHEET, '', RULES]

  if (!signals.some((signal) => TRIGGER_SIGNALS.includes(signal.kind))) {
    lines.push(
      '- Aucun signal d’entraînement ni de nutrition cette semaine : ne proposez aucun ajustement, rédigez seulement le commentaire.',
    )
  }
  if (signals.some((signal) => RECOVERY_SIGNALS.includes(signal.kind))) {
    lines.push('- Récupération moins bonne cette semaine : aucune hausse de charge ni de volume.')
  }

  const unlockedOn = addDays(guard.programSince, PROGRAM_CHANGE_MIN_DAYS)
  if (guard.today < unlockedOn) {
    lines.push(
      `- Le programme a changé le ${longDay(guard.programSince)} : aucune proposition de charge, de volume ni de remplacement avant le ${longDay(unlockedOn)}. Seule la cible de protéines peut être proposée.`,
    )
  }

  const beginnerUntil = guard.firstSessionDay && addDays(guard.firstSessionDay, BEGINNER_PERIOD_DAYS)
  if (!beginnerUntil || guard.today < beginnerUntil) {
    lines.push('- Brayan est en période débutant : aucune proposition "exercise_swap".')
  }

  const silenced = [...silencedKeys(history)]
  if (silenced.length > 0) {
    lines.push(`- Refusées trois fois, à ne plus jamais proposer (sorte:cible) : ${silenced.join(', ')}.`)
  }
  return lines.join('\n')
}

function describeSignal(signal: Signal): string {
  switch (signal.kind) {
    case 'stagnation': {
      const { exercise, slug, sessions, loadKg, since, atDumbbellMax } = signal.detail
      const atMax = atDumbbellMax
        ? ' C’est la charge la plus lourde de l’haltère, déjà validée : la descente lente est en cours.'
        : ''
      return `Stagnation : ${exercise} (${slug}), ${sessions} séances de suite à ${fr(loadKg)} kg sans valider toutes les séries, depuis le ${longDay(since)}.${atMax}`
    }
    case 'dumbbell_max': {
      const { exercise, slug, loadKg, validatedSessions, totalReps } = signal.detail
      const reps = totalReps === undefined ? '' : ` (${totalReps} répétitions au total à la dernière)`
      return `Haltère au maximum : ${exercise} (${slug}), ${validatedSessions} séances validées à ${fr(loadKg)} kg, la charge la plus lourde de l’haltère, dont la dernière${reps}.`
    }
    // Période du bilan (décision du 30/11/2026) : la dernière semaine complète, du lundi au
    // dimanche ; l'assiduité, sur les deux dernières, face aux objectifs de séances.
    case 'protein_deficit': {
      const { targetG, missedDays, loggedDays, averageProteinG } = signal.detail
      return `Déficit de protéines : cible de ${targetG} g manquée ${missedDays} jours sur ${loggedDays} saisis, sur la semaine du lundi au dimanche (moyenne ${fr(averageProteinG)} g).`
    }
    case 'low_adherence': {
      const { done, planned, rate } = signal.detail
      return `Assiduité faible : ${done} séances faites pour un objectif de ${planned} sur les deux dernières semaines complètes (${Math.round(rate * 100)} %).`
    }
    case 'weight_plateau': {
      const { slopeKgPerWeek, weighIns, from, to } = signal.detail
      return `Poids du matin qui ne baisse plus : pente de ${fr(slopeKgPerWeek, 2)} kg par semaine sur ${weighIns} pesées du matin, du ${longDay(from)} au ${longDay(to)}.`
    }
    case 'low_steps': {
      const { averagePerDay, daysMeasured, target } = signal.detail
      return `Pas sous l’objectif : ${fr(averagePerDay, 0)} par jour en moyenne sur ${daysMeasured} jours mesurés, pour un objectif de ${target}.`
    }
    case 'short_sleep': {
      const { averageHours, nightsMeasured, shortNights } = signal.detail
      return `Sommeil court : ${fr(averageHours, 1)} h par nuit en moyenne sur ${nightsMeasured} nuits, dont ${shortNights} sous ${SHORT_NIGHT_HOURS} h.`
    }
    case 'resting_hr_up': {
      const { averageBpm, baselineBpm } = signal.detail
      return `Fréquence cardiaque au repos en hausse : ${fr(averageBpm, 0)} bpm en moyenne, contre ${fr(baselineBpm, 0)} sur les quatre semaines précédentes.`
    }
    case 'hrv_down': {
      const { averageMs, baselineMs } = signal.detail
      return `Variabilité cardiaque en baisse : ${fr(averageMs, 0)} ms en moyenne, contre ${fr(baselineMs, 0)} sur les quatre semaines précédentes.`
    }
  }
}

function describeHealth(health: HealthStats): string[] {
  const measured = (value: number | null, text: (value: number) => string) =>
    value === null ? 'non mesuré' : text(value)
  const reference = (value: number | null) =>
    value === null ? 'référence non mesurée' : `référence ${fr(value, 0)}`
  // Sous le seuil de jours mesurés, l'écran refuse d'afficher la moyenne : le modèle est prévenu.
  const line = (label: string, value: number | null, daysMeasured: number, text: (value: number) => string) => {
    const body = `- ${label} : ${measured(value, text)}`
    return value !== null && daysMeasured < MIN_MEASURED_DAYS ? `${body} (données incomplètes)` : `${body}.`
  }
  const { steps, sleep, restingHr, hrv, vo2max, workouts } = health
  return [
    line('Pas', steps.averagePerDay, steps.daysMeasured, (avg) => `${fr(avg, 0)} par jour en moyenne sur ${steps.daysMeasured} jours mesurés (objectif ${steps.target})`),
    line('Sommeil', sleep.averageHours, sleep.nightsMeasured, (avg) => `${fr(avg, 1)} h par nuit en moyenne sur ${sleep.nightsMeasured} nuits mesurées, dont ${sleep.shortNights} sous ${SHORT_NIGHT_HOURS} h`),
    line('Fréquence cardiaque au repos', restingHr.averageBpm, restingHr.daysMeasured, (avg) => `${fr(avg, 0)} bpm (${reference(restingHr.baselineBpm)})`),
    line('Variabilité cardiaque', hrv.averageMs, hrv.daysMeasured, (avg) => `${fr(avg, 0)} ms (${reference(hrv.baselineMs)})`),
    `- Forme cardio (VO2 max) : ${measured(vo2max.last, (last) => `${fr(last, 1)}${vo2max.delta8Weeks === null ? '' : ` (${formatSigned(vo2max.delta8Weeks, 1)} sur 8 semaines)`}`)}.`,
    `- Activités : ${workouts.length === 0 ? 'aucune' : workouts.map((workout) => `${workout.kind} × ${workout.count} (${workout.minutes} min)`).join(', ')}.`,
    `- Jours sans données de la montre : ${health.missingDays} sur 7.`,
  ]
}

function describeWeek(signals: Signal[], summary: WeekStats, guard: GuardContext): string {
  const { sessions, protein, weight, waist } = summary
  const equipment = describeEquipment({ available: guard.availableEquipment, dumbbellLoads: guard.dumbbellLoads })
  // Un exercice qui revient deux jours (le rowing, les pompes du programme maison) a la même cible :
  // une ligne suffit, sinon le modèle croirait à deux exercices.
  const program = [...new Map(guard.program.map((exercise) => [exercise.slug, exercise])).values()]
  const lines = [
    `Période : du ${longDay(summary.from)} au ${longDay(summary.to)}.`,
    '',
    'Signaux :',
    ...signals.map((signal) => `- ${describeSignal(signal)}`),
    '',
    'Chiffres de la période :',
    `- Séances : ${sessions.done} faites pour un objectif de ${sessions.planned} cette semaine.`,
    `- Protéines : cible de ${protein.targetG} g atteinte ${protein.daysMet} jours sur ${protein.daysLogged} saisis.`,
    `- Poids du matin, moyenne de la période : ${weight.averageKg === null ? 'pas de pesée du matin' : `${fr(weight.averageKg)} kg`} ; tendance ${
      weight.trendKgPerWeek === null ? 'inconnue' : `${fr(weight.trendKgPerWeek, 2)} kg par semaine`
    }.`,
    `- Tour de taille : ${waist.lastCm === null ? 'non mesuré' : `${fr(waist.lastCm)} cm`}${
      waist.deltaCm4Weeks === null ? '' : ` (${fr(waist.deltaCm4Weeks)} cm sur 4 semaines)`
    }.`,
    ...(summary.health ? describeHealth(summary.health) : []),
    '',
    `Programme actif, en place depuis le ${longDay(guard.programSince)} :`,
    ...program.map((exercise) => {
      const unit = exercise.unit === 'seconds' ? ' s' : ''
      const load = !exercise.tracksLoad
        ? 'sans charge'
        : exercise.lastLoadKg === null
          ? 'jamais fait'
          : `dernière charge ${fr(exercise.lastLoadKg)} kg`
      // La fourchette entière, et la consigne de la ligne (tempo, côté) : 3 × 20 à 9 kg ne se juge
      // pas de la même façon avec une descente en 3 s (relecture du 17/12/2026).
      const reps =
        exercise.targetRepsMin !== undefined && exercise.targetRepsMin < exercise.targetReps
          ? `${exercise.targetRepsMin}-${exercise.targetReps}`
          : `${exercise.targetReps}`
      const note = exercise.note ? ` (${exercise.note})` : ''
      return `- ${exercise.slug} : ${exercise.name} (${exercise.equipment}), ${exercise.targetSets} × ${reps}${unit}${note}, ${load}`
    }),
    // Le matériel de Brayan et les charges de son haltère (programme maison, 17/12/2026).
    ...(equipment === null ? [] : [equipment]),
    `Cible de protéines actuelle : ${guard.proteinTargetG} g par jour.`,
  ]

  const beginner =
    !guard.firstSessionDay || guard.today < addDays(guard.firstSessionDay, BEGINNER_PERIOD_DAYS)
  if (!beginner) {
    lines.push(
      'Remplaçants permis :',
      ...program.map(
        (exercise) =>
          `- ${exercise.slug} → ${swapCandidates(exercise.slug, guard)
            .map((candidate) => candidate.slug)
            .join(', ')}`,
      ),
    )
  }
  return lines.join('\n')
}

/**
 * Trie la sortie du modèle : signal déclencheur, schéma, refus répétés, doublons,
 * garde-fous, récupération, puis plafond de trois. Seul ce qui passe tout est retenu ; le reste part au journal avec son motif.
 */
function sortProposals(reply: ModelReply, guard: GuardContext, history: ProposalRecord[], signals: Signal[]) {
  const accepted: Proposal[] = []
  const discarded: DiscardedProposal[] = []
  const triggered = signals.some((signal) => TRIGGER_SIGNALS.includes(signal.kind))

  const output = reply.json
  const items =
    output !== null && typeof output === 'object' && 'proposals' in output && Array.isArray(output.proposals)
      ? (output.proposals as unknown[])
      : null
  if (!items) {
    discarded.push({ proposal: reply.text, reason: `invalid_output:${reply.stopReason ?? 'unknown'}` })
    return { accepted, discarded, commentary: [] as string[] }
  }
  const { kept: commentary, discarded: commentaryDiscarded } = keepCommentary(
    (output as { commentary?: unknown }).commentary,
  )
  discarded.push(...commentaryDiscarded)

  const silenced = silencedKeys(history)
  // Une proposition expirée ne bloque plus sa paire : le bilan repart de données à jour.
  const pending = new Set(
    history
      .filter((record) => record.status === 'pending' && !isExpired(record.proposedOn, guard.today))
      .map((record) => proposalKey(record.kind, record.target)),
  )

  for (const item of items) {
    // Sans signal d'entraînement ou de nutrition, le bilan ne fait que commenter.
    if (!triggered) {
      discarded.push({ proposal: item, reason: 'no_trigger_signal' })
      continue
    }
    const parsed = ProposalSchema.safeParse(item)
    if (!parsed.success) {
      discarded.push({ proposal: item, reason: 'schema' })
      continue
    }
    const proposal = parsed.data
    const key = proposalKey(proposal.kind, proposal.target)
    if (silenced.has(key)) {
      discarded.push({ proposal, reason: 'refused_three_times' })
      continue
    }
    if (pending.has(key)) {
      discarded.push({ proposal, reason: 'already_pending' })
      continue
    }
    const verdict = applyGuards(proposal, guard)
    if (!verdict.ok) {
      discarded.push({ proposal, reason: verdict.reason })
      continue
    }
    const recovery = recoveryGuard(proposal, guard, signals)
    if (!recovery.ok) {
      discarded.push({ proposal, reason: recovery.reason })
      continue
    }
    const plateau = tempoPlateauGuard(proposal, signals)
    if (!plateau.ok) {
      discarded.push({ proposal, reason: plateau.reason })
      continue
    }
    // Dans l'ordre du modèle : les premières propositions valides sont gardées.
    if (accepted.length >= MAX_PROPOSALS) {
      discarded.push({ proposal, reason: 'over_limit' })
      continue
    }
    // Pas deux fois la même proposition dans un même bilan.
    pending.add(key)
    accepted.push(proposal)
  }
  return { accepted, discarded, commentary }
}

export async function POST(request: Request): Promise<Response> {
  // Avant toute lecture du corps et tout appel payant : sans jeton valide, rien ne part.
  const user = await verifyRequest(request)
  const token = bearerToken(request)
  if (!user || !token) return Response.json({ error: 'Authentification requise.' }, { status: 401 })

  const parsed = ReviewRequestSchema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return Response.json({ error: 'Requête invalide.' }, { status: 400 })
  const { signals, summary } = parsed.data

  const today = parisDay(new Date())
  const { from, weekOf } = reviewPeriod(today)
  // Le bilan se range sous le lundi de la date du serveur : la période d'une autre semaine (une
  // demande partie de l'écran de dimanche après minuit, ou attendue jusque-là) deviendrait le bilan
  // de la nouvelle semaine. Rien n'est lu, payé ni enregistré ; l'écran de la semaine fera sa demande.
  // La période du serveur est rendue : le téléphone sait ainsi, quelle que soit son horloge, si la
  // semaine de son écran est passée.
  if (summary.from !== from) {
    return Response.json({ error: 'La semaine de ce bilan est passée.', from }, { status: 409 })
  }

  try {
    const store = supabaseReviewStore(token)

    // Un bilan par semaine : le rouvrir ne coûte aucun appel au modèle.
    const existing = await store.findReview(weekOf)
    if (existing) {
      return Response.json({
        review: existing,
        proposals: await store.proposalsOf(existing.id),
        commentary: existing.commentary,
      })
    }
    // Rien à interpréter, rien à payer.
    if (!hasData(summary)) return Response.json({ review: null, proposals: [], commentary: [] })

    const { guard, history } = await store.loadContext(today)
    const reply = await callModel('deep', {
      system: systemPrompt(guard, history, signals),
      messages: [{ role: 'user', content: describeWeek(signals, summary, guard) }],
      schema: ReviewOutputSchema,
    })
    const { accepted, discarded, commentary } = sortProposals(reply, guard, history, signals)

    const review = await store.saveReview({
      weekOf,
      signals,
      summary,
      commentary,
      discarded,
      model: reply.model,
      inputTokens: reply.usage.inputTokens,
      outputTokens: reply.usage.outputTokens,
    })
    if (!review) {
      // Un autre appel a établi le bilan entre-temps : c'est le sien qui fait foi.
      const current = await store.findReview(weekOf)
      return Response.json({
        review: current,
        proposals: current ? await store.proposalsOf(current.id) : [],
        commentary: current?.commentary ?? [],
      })
    }

    // Les motifs seulement : les phrases écartées citent des mesures, qui restent dans weekly_reviews.discarded.
    if (discarded.length > 0) {
      console.info('Propositions écartées', { count: discarded.length, reasons: discarded.map((item) => item.reason) })
    }
    let proposals: Awaited<ReturnType<typeof store.insertProposals>> = []
    try {
      if (accepted.length > 0) proposals = await store.insertProposals(review.id, accepted)
    } catch (error) {
      // Sans ses propositions, le bilan ne doit pas compter pour la semaine : on l'annule,
      // la prochaine ouverture le refera.
      await store.deleteReview(review.id).catch((cleanup) => console.error('Annulation du bilan en échec', cleanup))
      throw error
    }
    return Response.json({ review, proposals, commentary })
  } catch (error) {
    // Jamais l'erreur entière : une erreur Postgres peut citer la ligne refusée, donc des valeurs mesurées.
    console.error('Bilan en échec', { code: codeOf(error) })
    return Response.json({ error: 'Bilan indisponible pour le moment.' }, { status: 502 })
  }
}
