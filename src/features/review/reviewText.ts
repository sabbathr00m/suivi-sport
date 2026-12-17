import type { ProposalContent } from '../../lib/domain/proposals'
import { SHORT_NIGHT_HOURS, SLEEP_TARGET_HOURS, type HealthStats } from '../../lib/domain/health'
import type { Signal } from '../../lib/domain/signals'
import { formatCount, formatHours, formatNumber, formatSigned } from '../../lib/format'

/**
 * Répétitions visées après une proposition de volume : `reps` devient le haut de la fourchette, et
 * le bas garde l'écart d'avant sans descendre sous 1, comme accept_proposal. Sans écart connu (ou
 * nul), une seule valeur.
 */
function repsAfter(reps: number, span: number | undefined): { min: number; max: number } {
  return { min: Math.max(1, reps - (span ?? 0)), max: reps }
}

/** Intitulé d'une proposition : sur quoi elle porte, et le changement proposé. */
export function proposalTitle(
  proposal: ProposalContent,
  names: Record<string, string>,
  repSpans: Record<string, number> = {},
): string {
  const name = names[proposal.target] ?? proposal.target
  switch (proposal.kind) {
    case 'load':
      return `Charge de travail · ${name} : ${formatNumber(proposal.change.loadKg)} kg`
    case 'volume': {
      const { min, max } = repsAfter(proposal.change.reps, repSpans[proposal.target])
      return `Volume · ${name} : ${proposal.change.sets} × ${min === max ? max : `${min}-${max}`}`
    }
    case 'protein_target':
      return `Cible de protéines : ${proposal.change.grams} g par jour`
    case 'exercise_swap': {
      const { replacementSlug } = proposal.change
      return `Remplacement · ${name} → ${names[replacementSlug] ?? replacementSlug}`
    }
  }
}

/** Catégorie d'une proposition, au-dessus de son changement : l'exercice, ou la cible de protéines. */
export function proposalCategory(
  proposal: ProposalContent,
  names: Record<string, string>,
): { label: string; tone: 'seance' | 'proteines' } {
  return proposal.kind === 'protein_target'
    ? { label: 'Cible de protéines', tone: 'proteines' }
    : { label: names[proposal.target] ?? proposal.target, tone: 'seance' }
}

/** Le changement proposé, écrit en gros (maquette 10:355) : « Passer à 3 séries de 8 ». */
export function proposalHeadline(
  proposal: ProposalContent,
  names: Record<string, string>,
  proteinTargetG: number | null,
  repSpans: Record<string, number> = {},
): string {
  switch (proposal.kind) {
    case 'load':
      return `Passer à ${formatNumber(proposal.change.loadKg)} kg`
    case 'volume': {
      // Programme maison : une fourchette, « Passer à 4 séries de 11 à 15 ».
      const { min, max } = repsAfter(proposal.change.reps, repSpans[proposal.target])
      return `Passer à ${proposal.change.sets} séries de ${min === max ? max : `${min} à ${max}`}`
    }
    case 'protein_target':
      return proteinTargetG === null
        ? `Passer à ${proposal.change.grams} g par jour`
        : `Passer de ${formatNumber(proteinTargetG)} à ${proposal.change.grams} g par jour`
    case 'exercise_swap': {
      const { replacementSlug } = proposal.change
      return `Remplacer par ${names[replacementSlug] ?? replacementSlug}`
    }
  }
}

const WORKOUT_LABELS: Record<string, string> = {
  'Outdoor Walk': 'marche',
  'Indoor Walk': 'marche',
  Walking: 'marche',
  'Outdoor Cycle': 'vélo',
  'Indoor Cycle': 'vélo',
  Cycling: 'vélo',
  'Outdoor Run': 'course',
  Running: 'course',
  'Traditional Strength Training': 'musculation',
  'Functional Strength Training': 'musculation',
}

/** Nom d'une activité de la montre en français ; un type inconnu garde son nom. */
export function workoutLabel(kind: string): string {
  return WORKOUT_LABELS[kind] ?? kind
}

/** Un signal en une ligne, tel que le calcul l'a établi. */
export function signalText(signal: Signal): string {
  switch (signal.kind) {
    case 'stagnation': {
      const { exercise, sessions, loadKg, atDumbbellMax } = signal.detail
      const atMax = atDumbbellMax ? ', avec la descente lente' : ''
      return `${exercise} : ${sessions} séances de suite à ${formatNumber(loadKg)} kg sans valider${atMax}`
    }
    case 'dumbbell_max': {
      // L'haltère ne monte plus : le bilan peut ajouter du volume.
      const { exercise, loadKg, validatedSessions } = signal.detail
      return `${exercise} : ${formatNumber(loadKg)} kg validés ${validatedSessions} fois, le maximum de l’haltère`
    }
    case 'protein_deficit': {
      const { missedDays, loggedDays } = signal.detail
      return `Protéines : cible manquée ${missedDays} jours sur ${loggedDays} saisis`
    }
    case 'low_adherence': {
      const { done, planned, windowDays } = signal.detail
      // Les séances se font n'importe quel jour : seul leur nombre compte face à l'objectif.
      return `Assiduité : ${done} séances sur ${planned} attendues en ${windowDays} jours`
    }
    case 'weight_plateau':
      return `Poids : ${formatSigned(signal.detail.slopeKgPerWeek)} kg par semaine sur 3 semaines, il ne baisse plus`
    case 'low_steps': {
      const { averagePerDay, target } = signal.detail
      return `Pas : ${formatCount(averagePerDay)} par jour en moyenne, sous l’objectif de ${formatCount(target)}`
    }
    case 'short_sleep': {
      const { averageHours, shortNights } = signal.detail
      // Le signal part aussi d'une moyenne sous l'objectif, sans aucune nuit courte.
      return shortNights === 0
        ? `Sommeil : ${formatHours(averageHours)} par nuit en moyenne, sous l’objectif de ${SLEEP_TARGET_HOURS} h`
        : `Sommeil : ${formatHours(averageHours)} par nuit en moyenne, ${shortNights} ${shortNights > 1 ? 'nuits' : 'nuit'} sous ${SHORT_NIGHT_HOURS} h`
    }
    case 'resting_hr_up': {
      const { averageBpm, baselineBpm } = signal.detail
      return `Fréquence cardiaque au repos : ${formatNumber(averageBpm, 0)} bpm, contre ${formatNumber(baselineBpm, 0)} d’habitude`
    }
    case 'hrv_down': {
      const { averageMs, baselineMs } = signal.detail
      return `Variabilité cardiaque : ${formatNumber(averageMs, 0)} ms, contre ${formatNumber(baselineMs, 0)} d’habitude`
    }
  }
}

/** Les séances de la montre, réunies par nom français : « marche × 2 (1 h 35) ». */
export function workoutsLine(health: HealthStats): string | null {
  if (health.workouts.length === 0) return null
  const byLabel = new Map<string, { count: number; minutes: number }>()
  for (const { kind, count, minutes } of health.workouts) {
    const label = workoutLabel(kind)
    const group = byLabel.get(label) ?? { count: 0, minutes: 0 }
    byLabel.set(label, { count: group.count + count, minutes: group.minutes + minutes })
  }
  const parts = [...byLabel].map(([label, { count, minutes }]) => `${label} × ${count} (${formatHours(minutes / 60)})`)
  return `Activités de la montre : ${parts.join(' · ')}`
}
