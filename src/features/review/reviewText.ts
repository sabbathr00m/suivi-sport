import type { ProposalContent } from '../../lib/domain/proposals'
import { SHORT_NIGHT_HOURS } from '../../lib/domain/health'
import type { Signal } from '../../lib/domain/signals'
import { formatCount, formatHours, formatNumber, formatSigned } from '../../lib/format'

/** Intitulé d'une proposition : sur quoi elle porte, et le changement proposé. */
export function proposalTitle(proposal: ProposalContent, names: Record<string, string>): string {
  const name = names[proposal.target] ?? proposal.target
  switch (proposal.kind) {
    case 'load':
      return `Charge de travail · ${name} : ${formatNumber(proposal.change.loadKg)} kg`
    case 'volume':
      return `Volume · ${name} : ${proposal.change.sets} × ${proposal.change.reps}`
    case 'protein_target':
      return `Cible de protéines : ${proposal.change.grams} g par jour`
    case 'exercise_swap': {
      const { replacementSlug } = proposal.change
      return `Remplacement · ${name} → ${names[replacementSlug] ?? replacementSlug}`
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
      const { exercise, sessions, loadKg } = signal.detail
      return `${exercise} : ${sessions} séances de suite à ${formatNumber(loadKg)} kg sans valider`
    }
    case 'protein_deficit': {
      const { missedDays, loggedDays } = signal.detail
      return `Protéines : cible manquée ${missedDays} jours sur ${loggedDays} saisis`
    }
    case 'low_adherence': {
      const { done, planned, windowDays } = signal.detail
      return `Assiduité : ${done} séances sur ${planned} prévues en ${windowDays} jours`
    }
    case 'weight_plateau':
      return `Poids : ${formatSigned(signal.detail.slopeKgPerWeek)} kg par semaine sur 3 semaines, il ne baisse plus`
    case 'low_steps': {
      const { averagePerDay, target } = signal.detail
      return `Pas : ${formatCount(averagePerDay)} par jour en moyenne, sous l’objectif de ${formatCount(target)}`
    }
    case 'short_sleep': {
      const { averageHours, shortNights } = signal.detail
      return `Sommeil : ${formatHours(averageHours)} par nuit en moyenne, ${shortNights} ${shortNights > 1 ? 'nuits' : 'nuit'} sous ${SHORT_NIGHT_HOURS} h`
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
