import { MIN_MEASURED_DAYS, SHORT_NIGHT_HOURS, type HealthStats } from '../../lib/domain/health'
import type { Signal } from '../../lib/domain/signals'
import type { WeekStats } from '../../lib/domain/weeklyReview'
import { formatCount, formatHours, formatNumber, formatSigned } from '../../lib/format'
import { StatTile } from '../../ui/StatTile'
import { ExplainButton } from '../explain/ExplainButton'
import { vo2maxShown } from '../explain/explanations'

const NBSP = ' '
const DASH = '—'

/** Tuile concernée par chaque signal : elle porte l'icône d'attention, jamais la couleur seule. */
const SIGNAL_TILE: Partial<Record<Signal['kind'], string>> = {
  protein_deficit: 'Protéines',
  low_adherence: 'Séances',
  weight_plateau: 'Pesée de la semaine',
  low_steps: 'Pas',
  short_sleep: 'Sommeil',
  resting_hr_up: 'Fréquence au repos',
  hrv_down: 'Variabilité',
}

/** Sous le minimum de jours mesurés, pas de chiffre : « données incomplètes (3 jours mesurés) ». */
function incomplete(measured: number, unit: 'jour' | 'nuit'): string | null {
  if (measured === 0 || measured >= MIN_MEASURED_DAYS) return null
  const plural = measured > 1 ? 's' : ''
  return `données incomplètes (${measured} ${unit}${plural} ${unit === 'nuit' ? 'mesurée' : 'mesuré'}${plural})`
}

/** Une mesure de la montre : son chiffre, ou l'état de ses données à la place. */
function watchFigure(measured: number, unit: 'jour' | 'nuit', figure: () => { value: string; sub: string }) {
  const missing = incomplete(measured, unit)
  if (missing) return { value: DASH, sub: missing }
  if (measured === 0) return { value: DASH, sub: 'pas de mesure' }
  return figure()
}

/** Les tuiles de la montre (conception, §8.5) : pas, sommeil, fréquence au repos, variabilité, VO2 max. */
export function WatchTiles({ health, warned }: { health: HealthStats; warned: Set<string> }) {
  const { steps, sleep, restingHr, hrv, vo2max } = health
  const stepFigure = watchFigure(steps.daysMeasured, 'jour', () => ({
    value: formatCount(steps.averagePerDay ?? 0),
    sub: `par jour · objectif ${formatCount(steps.target)}`,
  }))
  const sleepFigure = watchFigure(sleep.nightsMeasured, 'nuit', () => ({
    value: formatHours(sleep.averageHours ?? 0),
    sub:
      sleep.shortNights > 0
        ? `par nuit · ${sleep.shortNights} ${sleep.shortNights > 1 ? 'nuits' : 'nuit'} sous ${SHORT_NIGHT_HOURS} h`
        : 'par nuit',
  }))
  const habit = (baseline: number | null) => (baseline === null ? 'pas encore d’habitude' : `habitude ${formatNumber(baseline, 0)}`)
  const heartFigure = watchFigure(restingHr.daysMeasured, 'jour', () => ({
    value: `${formatNumber(restingHr.averageBpm ?? 0, 0)}${NBSP}bpm`,
    sub: habit(restingHr.baselineBpm),
  }))
  const hrvFigure = watchFigure(hrv.daysMeasured, 'jour', () => ({
    value: `${formatNumber(hrv.averageMs ?? 0, 0)}${NBSP}ms`,
    sub: habit(hrv.baselineMs),
  }))

  return (
    <>
      {/* Explication de chaque chiffre (11/12/2026) : le coach reçoit déjà les mesures de la montre,
          sauf la VO2 max, dont le « i » transmet ce que la tuile affiche. */}
      <StatTile
        icon="activite"
        tone="activite"
        label="Pas"
        {...stepFigure}
        warning={warned.has('Pas')}
        info={<ExplainButton topic="pas" />}
      />
      <StatTile
        icon="sommeil"
        tone="sommeil"
        label="Sommeil"
        {...sleepFigure}
        warning={warned.has('Sommeil')}
        info={<ExplainButton topic="sommeil" />}
      />
      <StatTile
        icon="coeur"
        tone="coeur"
        label="Fréquence au repos"
        {...heartFigure}
        warning={warned.has('Fréquence au repos')}
        info={<ExplainButton topic="frequence-repos" />}
      />
      <StatTile
        icon="coeur"
        tone="coeur"
        label="Variabilité"
        {...hrvFigure}
        warning={warned.has('Variabilité')}
        info={<ExplainButton topic="variabilite" />}
      />
      {vo2max.last !== null && (
        <StatTile
          icon="coeur"
          tone="coeur"
          label="Forme cardio (VO2 max)"
          value={formatNumber(vo2max.last, 1)}
          sub={vo2max.delta8Weeks === null ? undefined : `${formatSigned(vo2max.delta8Weeks, 1)} en 8 semaines`}
          wide
          info={<ExplainButton topic="vo2max" shown={vo2maxShown(vo2max.last, vo2max.delta8Weeks)} />}
        />
      )}
    </>
  )
}

type Props = {
  stats: WeekStats
  /** Dernière pesée de la semaine ; `null` sans pesée. */
  weighIn: number | null
  signals: Signal[]
  /** Faux quand la montre est muette depuis plus de 14 jours : ses chiffres ne disent plus rien. */
  watch: boolean
}

/** Chiffres de la semaine en tuiles (conception, §8.5 ; maquette 10:355). */
export function WeekTiles({ stats, weighIn, signals, watch }: Props) {
  const warned = new Set(signals.flatMap((signal) => (SIGNAL_TILE[signal.kind] ? [SIGNAL_TILE[signal.kind]!] : [])))
  const { sessions, protein, weight, waist, health } = stats

  return (
    <div className="tuiles">
      {/* Explication de chaque chiffre (11/12/2026) : le coach reçoit déjà les chiffres de la semaine,
          leur « i » ne lui propose que la question. */}
      <StatTile
        icon="seance"
        tone="seance"
        label="Séances"
        value={`${sessions.done} sur ${sessions.planned}`}
        sub={sessions.planned > 0 && sessions.done >= sessions.planned ? 'toutes réalisées' : 'séances réalisées'}
        warning={warned.has('Séances')}
        info={<ExplainButton topic="seances-semaine" />}
      />
      <StatTile
        icon="proteines"
        tone="proteines"
        label="Protéines"
        value={protein.daysLogged === 0 ? DASH : `${protein.daysMet} sur ${protein.daysLogged}`}
        sub={protein.daysLogged === 0 ? 'pas de saisie' : 'jours à la cible'}
        warning={warned.has('Protéines')}
        info={<ExplainButton topic="proteines-semaine" />}
      />
      <StatTile
        icon="corps"
        tone="corps"
        label="Pesée de la semaine"
        value={weighIn === null ? DASH : `${formatNumber(weighIn, 1)}${NBSP}kg`}
        info={<ExplainButton topic="poids" />}
        sub={
          weighIn === null
            ? 'Pas de pesée'
            : weight.trendKgPerWeek === null
              ? undefined
              : `${formatSigned(weight.trendKgPerWeek)}${NBSP}kg par semaine`
        }
        warning={warned.has('Pesée de la semaine')}
      />
      <StatTile
        icon="corps"
        tone="corps"
        label="Tour de taille"
        value={waist.lastCm === null ? DASH : `${formatNumber(waist.lastCm, 1)}${NBSP}cm`}
        sub={
          waist.lastCm === null
            ? 'non mesuré'
            : waist.deltaCm4Weeks === null
              ? undefined
              : `${formatSigned(waist.deltaCm4Weeks, 1)}${NBSP}cm en 4 semaines`
        }
        info={<ExplainButton topic="tour-de-taille" />}
      />
      {watch && health && <WatchTiles health={health} warned={warned} />}
    </div>
  )
}

