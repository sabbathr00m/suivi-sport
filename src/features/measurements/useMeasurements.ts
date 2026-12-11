import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { morningTrend } from '../../lib/domain/signals'
import { addDays, parisDay } from '../../lib/domain/week'
import { waistChange } from '../../lib/domain/weeklyReview'
import { dailyWeighIns, morningWeighIns, weighInOf, type DayPoint, type WeighIn } from '../../lib/domain/weight'
import * as api from './measurementsApi'
import type { Measurement } from './measurementsApi'
import { overlayTape, type Tape } from './tape'

export type MeasurementsState = {
  loading: boolean
  error: string | null
  /** Mensurations par jour : anciennes lignes hebdomadaires et saisies sans poids. */
  measurements: Measurement[]
  /**
   * Poids du matin, un par jour : la série de la tendance (11/12/2026), anciennes pesées
   * hebdomadaires comprises.
   */
  weighIns: DayPoint[]
  /** Poids du soir, un par jour, pour information. */
  evenings: DayPoint[]
  /** Dernière pesée du matin : le chiffre de la balance, jamais une moyenne ; la tendance lisse les jours (11/12/2026). */
  lastWeighIn: DayPoint | null
  /** Jour de la dernière pesée, du matin ou du soir : c'est elle qui compte pour le rappel de la semaine. */
  lastWeighInDay: string | null
  /** Tendance sur 3 semaines ; `null` sans au moins 4 matins sur 18 jours (garde du plateau). */
  trendKgPerWeek: number | null
  /** Tours de taille, un par jour. */
  waists: DayPoint[]
  waist: { lastCm: number | null; deltaCm4Weeks: number | null }
  /** Jour du dernier tour de taille. */
  lastWaistDay: string | null
  /** Jour de la dernière pesée venue de la balance par Apple Santé. */
  lastScaleDay: string | null
  /** Premier jour où quoi que ce soit a été mesuré. */
  firstDay: string | null
  /** Mesures lues (lignes de mensurations et pesées horodatées) : 0 tant que rien n'est noté. */
  count: number
  /**
   * Enregistre une saisie : le poids devient une pesée à l'heure de l'enregistrement, le tour de
   * taille et les mensurations remplacent ceux du jour. Vrai si tout est enregistré.
   */
  save(entry: Omit<Measurement, 'measuredOn'>): Promise<boolean>
  /** Relit les mesures, sans effacer celles qui sont affichées. */
  reload(): void
}

const LOAD_ERROR = 'Les mesures n’ont pas pu être chargées.'
const SAVE_ERROR = 'La mesure n’a pas été enregistrée. Elle reste affichée ; réessayez quand le réseau revient.'

/** Pesées horodatées lues : un an, la plus longue période de Corps. */
const WEIGH_IN_VIEW_DAYS = 365

const round = (value: number, digits: number) => Number(value.toFixed(digits))

/** Une saisie de cet écran, affichée avant que la base ne l'ait. */
type Edit = {
  weighIn: WeighIn | null
  tape: { day: string; tape: Tape } | null
  /** L'enregistrement a répondu, réussi ou non. */
  settled: boolean
  /**
   * L'enregistrement a échoué : rien n'est en base. La saisie reste affichée, rejouée sur chaque
   * lecture tant que l'écran est monté (retour dans l'app compris), comme le dit SAVE_ERROR, jusqu'à
   * ce qu'une saisie plus récente de la même chose la recouvre (relecture du 11/12/2026).
   */
  failed: boolean
}

/**
 * Une nouvelle saisie recouvre les saisies en échec de la même chose : les mensurations du même
 * jour (elle remplace les quatre valeurs), le poids de la même demi-journée (la dernière saisie fait
 * foi). Rejouées après elle, une fois en base, elles l'effaceraient.
 */
function withoutCovered(edits: Edit[], edit: Edit): Edit[] {
  return edits.flatMap((known) => {
    if (!known.failed) return [known]
    const sameHalfDay =
      known.weighIn !== null &&
      edit.weighIn !== null &&
      known.weighIn.day === edit.weighIn.day &&
      known.weighIn.slot === edit.weighIn.slot
    const sameDay = known.tape !== null && edit.tape !== null && known.tape.day === edit.tape.day
    if (!sameHalfDay && !sameDay) return [known]
    const left = { ...known, weighIn: sameHalfDay ? null : known.weighIn, tape: sameDay ? null : known.tape }
    return left.weighIn === null && left.tape === null ? [] : [left]
  })
}

function withEdit(rows: Measurement[], weighIns: WeighIn[], edit: Edit) {
  const { weighIn, tape } = edit
  return {
    // Rejouer une saisie ne la double pas : une pesée par instant, une ligne de mensurations par jour.
    weighIns: weighIn === null ? weighIns : [...weighIns.filter((known) => known.at !== weighIn.at), weighIn],
    rows:
      tape === null
        ? rows
        : [
            ...rows.filter((row) => row.measuredOn !== tape.day),
            overlayTape(
              tape.day,
              rows.find((row) => row.measuredOn === tape.day),
              tape.tape,
            ),
          ].sort((a, b) => a.measuredOn.localeCompare(b.measuredOn)),
  }
}

/**
 * Mensurations et pesées pour les vues. `visible` faux : l'écran est caché (sous le mode séance,
 * un détail ou un autre onglet) et ne relit pas au retour dans l'app.
 */
export function useMeasurements(date: Date, visible = true): MeasurementsState {
  const today = parisDay(date)

  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [measurements, setMeasurements] = useState<Measurement[]>([])
  const [timed, setTimed] = useState<WeighIn[]>([])
  const [attempt, setAttempt] = useState(0)
  const edits = useRef<Edit[]>([])

  useEffect(() => {
    let active = true
    setLoading(true)
    // Une lecture partie avant une saisie, ou pendant son enregistrement, peut ne pas l'avoir : la
    // saisie est rejouée sur ce qu'elle lit (garde de révision, comme J2 dans useSessionLog). Une
    // saisie déjà enregistrée au départ de la lecture est dans la base : elle n'est plus rejouée.
    // Une saisie en échec n'y est pas : elle reste rejouée (voir Edit.failed).
    const settledAtStart = edits.current.filter((edit) => edit.settled && !edit.failed)
    // Relu aussi au changement de jour, comme la montre : l'écran peut rester ouvert à minuit.
    Promise.all([api.fetchMeasurements(), api.fetchWeighIns(addDays(today, -WEIGH_IN_VIEW_DAYS))])
      .then(([rows, weighIns]) => {
        if (!active) return
        edits.current = edits.current.filter((edit) => !settledAtStart.includes(edit))
        let state = { rows, weighIns }
        for (const edit of edits.current) state = withEdit(state.rows, state.weighIns, edit)
        setMeasurements(state.rows)
        setTimed(state.weighIns)
        setError((current) => (current === LOAD_ERROR ? null : current))
      })
      .catch(() => {
        // Une saisie non enregistrée reste le message à lire : elle est toujours affichée.
        if (active) setError((current) => (current === SAVE_ERROR ? current : LOAD_ERROR))
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [today, attempt])

  useEffect(() => {
    // Les pesées arrivent d'Apple Santé pendant que l'app dort (11/12/2026) : relecture au retour
    // au premier plan. Un écran caché ne relit pas (contrat X1) : il relit en redevenant visible
    // (useRefreshOnReturn), puis à chaque retour dans l'app.
    if (!visible) return
    const onVisible = () => {
      if (document.visibilityState === 'visible') setAttempt((count) => count + 1)
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [visible])

  const reload = useCallback(() => setAttempt((count) => count + 1), [])

  const save = useCallback(
    async (input: Omit<Measurement, 'measuredOn'>) => {
      const { weightKg, waistCm, armCm, thighCm, chestCm } = input
      const tape: Tape = { waistCm, armCm, thighCm, chestCm }
      const hasTape = [waistCm, armCm, thighCm, chestCm].some((value) => value !== null)
      const edit: Edit = {
        // L'heure vient de l'horloge à l'enregistrement : `date` ne change qu'avec le jour.
        weighIn: weightKg === null ? null : weighInOf({ at: new Date().toISOString(), kg: weightKg, source: 'manuel' }),
        tape: hasTape ? { day: today, tape } : null,
        settled: false,
        failed: false,
      }
      edits.current = [...withoutCovered(edits.current, edit), edit]
      setError(null)
      // Optimiste : la pesée s'ajoute (la dernière saisie de la demi-journée fait foi), les
      // mensurations remplacent celles du jour.
      setMeasurements((rows) => withEdit(rows, [], edit).rows)
      setTimed((weighIns) => withEdit([], weighIns, edit).weighIns)
      try {
        await Promise.all([
          edit.weighIn && api.saveWeighIn({ at: edit.weighIn.at, kg: edit.weighIn.kg }),
          edit.tape && api.saveTapeMeasurement(edit.tape.day, tape),
        ])
        // Une saisie plus ancienne, d'autre chose, peut rester affichée sans être en base.
        if (edits.current.some((known) => known.failed)) setError(SAVE_ERROR)
        return true
      } catch {
        edit.failed = true
        setError(SAVE_ERROR)
        return false
      } finally {
        edit.settled = true
      }
    },
    [today],
  )

  // Formatage d'une date par pesée et moyenne glissante : calculés quand les données changent,
  // pas à chaque rendu. Une pesée datée après le jour de l'app (0 h 01, l'app encore à la veille)
  // attend le changement de jour.
  const derived = useMemo(() => {
    const weighIns = timed.filter((weighIn) => weighIn.day <= today)
    const rows = measurements.filter((row) => row.measuredOn <= today)
    const weekly = rows.flatMap((row) => (row.weightKg === null ? [] : [{ day: row.measuredOn, value: row.weightKg }]))
    const mornings = morningWeighIns(weighIns, weekly)
    const waists = rows.flatMap((row) => (row.waistCm === null ? [] : [{ day: row.measuredOn, value: row.waistCm }]))
    const latest = (days: string[]) => days.reduce<string | null>((max, day) => (max === null || day > max ? day : max), null)
    const trend = morningTrend(mornings)
    const earliest = [...measurements.map((row) => row.measuredOn), ...timed.map((weighIn) => weighIn.day)].reduce<
      string | null
    >((min, day) => (min === null || day < min ? day : min), null)
    return {
      weighIns: mornings,
      evenings: dailyWeighIns(weighIns, 'soir'),
      lastWeighIn: mornings.at(-1) ?? null,
      lastWeighInDay: latest([...weekly.map((point) => point.day), ...weighIns.map((weighIn) => weighIn.day)]),
      trendKgPerWeek: trend === null ? null : round(trend, 2),
      waists,
      waist: waistChange(waists, today),
      lastWaistDay: waists.at(-1)?.day ?? null,
      lastScaleDay: latest(weighIns.filter((weighIn) => weighIn.source === 'sante').map((weighIn) => weighIn.day)),
      firstDay: earliest,
    }
  }, [measurements, timed, today])

  return {
    loading,
    error,
    measurements,
    ...derived,
    count: measurements.length + timed.length,
    save,
    reload,
  }
}
