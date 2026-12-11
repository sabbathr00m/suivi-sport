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
  /**
   * Jour de la dernière pesée, du matin ou du soir : c'est elle qui compte pour le rappel de la
   * semaine. Une saisie non enregistrée n'y compte pas : le rappel revient pour la ressaisir.
   */
  lastWeighInDay: string | null
  /** Tendance sur 3 semaines ; `null` sans au moins 4 matins sur 18 jours (garde du plateau). */
  trendKgPerWeek: number | null
  /** Tours de taille, un par jour. */
  waists: DayPoint[]
  waist: { lastCm: number | null; deltaCm4Weeks: number | null }
  /** Jour du dernier tour de taille enregistré (comme `lastWeighInDay`, sans saisie non enregistrée). */
  lastWaistDay: string | null
  /** Jour de la dernière pesée venue de la balance par Apple Santé. */
  lastScaleDay: string | null
  /** Premier jour où quoi que ce soit a été mesuré (sans saisie non enregistrée). */
  firstDay: string | null
  /**
   * Mesures notées (lignes de mensurations et pesées horodatées), sans saisie non enregistrée :
   * 0 tant que rien n'est noté, et « Pour bien démarrer » propose encore la première mesure. Un
   * écran qui montre les mesures se fie à ses séries, où une saisie non enregistrée s'affiche.
   */
  count: number
  /**
   * Enregistre une saisie : le poids devient une pesée à l'heure de l'enregistrement, le tour de
   * taille et les mensurations remplacent ceux du jour. Vrai si tout est enregistré.
   */
  save(entry: Omit<Measurement, 'measuredOn'>): Promise<boolean>
  /** Relit les mesures, sans effacer celles qui sont affichées. */
  reload(): void
  /**
   * Vrai dès qu'une lecture a réussi. Faux avant, et après une lecture ratée : les séries ne portent
   * alors que les saisies de cet écran, sans l'historique (relecture du 11/12/2026).
   */
  loaded: boolean
}

export const LOAD_ERROR = 'Les mesures n’ont pas pu être chargées.'
const SAVE_ERROR = 'La mesure n’a pas été enregistrée. Elle reste affichée ; réessayez quand le réseau revient.'

/** Pesées horodatées lues : un an, la plus longue période de Corps. */
const WEIGH_IN_VIEW_DAYS = 365

const round = (value: number, digits: number) => Number(value.toFixed(digits))

/** Une saisie de cet écran, affichée par-dessus ce qu'a lu la base tant qu'il le faut. */
type Edit = {
  /** Rang de la saisie sur cet écran : la plus récente d'une même chose recouvre les autres. */
  seq: number
  weighIn: WeighIn | null
  tape: { day: string; tape: Tape } | null
  /** Enregistrée : la base l'a. Elle reste affichée jusqu'à une lecture partie après. */
  saved: boolean
  /**
   * L'enregistrement a échoué : rien n'est en base. La saisie reste affichée tant que l'écran est
   * monté (retour dans l'app compris), comme le dit SAVE_ERROR, jusqu'à ce qu'une saisie plus
   * récente de la même chose la recouvre, ou qu'une lecture partie après elle la trouve en base
   * (`notInBase`). Elle
   * ne compte pas comme mesure faite : le rappel de la semaine revient, et sa ressaisie la recouvre
   * (relecture du 11/12/2026).
   */
  failed: boolean
}

/**
 * Ce que recouvre une saisie : les mensurations du jour (une saisie remplace les quatre valeurs),
 * et les pesées du jour. Une pesée ressaisie l'après-midi, après un échec le matin, compte comme
 * pesée du soir : elle recouvre quand même celle du matin, qui ne pourrait plus être ressaisie.
 */
const weighInKey = (day: string) => `pesee:${day}`
const tapeKey = (day: string) => `mensurations:${day}`

/**
 * Ce qui reste affiché d'une saisie : rien de ce qu'une saisie plus récente de cet écran a recouvert,
 * même enregistrée et déjà relue depuis. Sinon, rejouée par-dessus la base, elle effacerait la plus
 * récente (relecture du 11/12/2026). Les mensurations d'un jour n'ont qu'une valeur : la plus
 * récente seule s'affiche, quel que soit l'état de l'envoi. Les pesées sont des points distincts :
 * une pesée en cours ou enregistrée reste, seule une pesée en échec est recouverte.
 */
function stillShown(edit: Edit, newest: Map<string, number>): Edit[] {
  const weighIn =
    edit.weighIn !== null && (!edit.failed || newest.get(weighInKey(edit.weighIn.day)) === edit.seq)
      ? edit.weighIn
      : null
  const tape = edit.tape !== null && newest.get(tapeKey(edit.tape.day)) === edit.seq ? edit.tape : null
  return weighIn === null && tape === null ? [] : [{ ...edit, weighIn, tape }]
}

type Read = { rows: Measurement[]; weighIns: WeighIn[] }

/**
 * Une mensuration telle que la base la garde, avec un chiffre après la virgule : arrondie sur son
 * écriture décimale, la moitié vers le haut, comme Postgres pour un nombre positif. `toFixed`
 * arrondirait le nombre binaire : 93,05 y vaut 93,0499…, il deviendrait 93,0 quand la base garde
 * 93,1 (relecture du 11/12/2026).
 */
const asStored = (value: number | null) => {
  if (value === null) return null
  const tenths = Math.round(Number(`${value}e1`))
  return Number.isFinite(tenths) ? tenths / 10 : value
}

const sameTape = (row: Measurement, tape: Tape) =>
  (['waistCm', 'armCm', 'thighCm', 'chestCm'] as const).every((key) => asStored(row[key]) === asStored(tape[key]))

/**
 * Ce qui reste d'une saisie en échec après une lecture réussie : rien de ce que la base a déjà.
 * L'écriture a pu passer et sa réponse se perdre (une pesée au même instant, la base n'en gardant
 * qu'une par instant ; les mensurations du jour aux mêmes valeurs), ou la saisie a été refaite sur
 * un autre écran (une pesée à la main plus récente le même jour, comme une ressaisie sur
 * celui-ci). Sinon son message, et le bandeau d'Aujourd'hui avec lui, resteraient jusqu'au
 * lendemain (relecture du 11/12/2026). Une pesée de la balance ne la recouvre pas : une saisie à
 * la main l'emporte sur elle.
 */
function notInBase(edit: Edit, read: Read): Edit[] {
  const { weighIn, tape } = edit
  const weighInLeft =
    weighIn !== null &&
    !read.weighIns.some(
      (known) =>
        known.at === weighIn.at ||
        (known.source === 'manuel' && known.day === weighIn.day && known.at > weighIn.at),
    )
      ? weighIn
      : null
  const row = tape === null ? undefined : read.rows.find((known) => known.measuredOn === tape.day)
  const tapeLeft = tape !== null && !(row !== undefined && sameTape(row, tape.tape)) ? tape : null
  return weighInLeft === null && tapeLeft === null ? [] : [{ ...edit, weighIn: weighInLeft, tape: tapeLeft }]
}

function withEdit(state: Read, edit: Edit): Read {
  const { weighIn, tape } = edit
  return {
    // Rejouer une saisie ne la double pas : une pesée par instant, une ligne de mensurations par jour.
    weighIns: weighIn === null ? state.weighIns : [...state.weighIns.filter((known) => known.at !== weighIn.at), weighIn],
    rows:
      tape === null
        ? state.rows
        : [
            ...state.rows.filter((row) => row.measuredOn !== tape.day),
            overlayTape(
              tape.day,
              state.rows.find((row) => row.measuredOn === tape.day),
              tape.tape,
            ),
          ].sort((a, b) => a.measuredOn.localeCompare(b.measuredOn)),
  }
}

const latest = (days: string[]) => days.reduce<string | null>((max, day) => (max === null || day > max ? day : max), null)

/**
 * Mensurations et pesées pour les vues. `visible` faux : l'écran est caché (sous le mode séance,
 * un détail ou un autre onglet) et ne relit pas au retour dans l'app.
 */
export function useMeasurements(date: Date, visible = true): MeasurementsState {
  const today = parisDay(date)

  const [loading, setLoading] = useState(true)
  const [loadFailed, setLoadFailed] = useState(false)
  const [loaded, setLoaded] = useState(false)
  /** Ce qu'a lu la base, sans aucune saisie de cet écran. */
  const [read, setRead] = useState<Read>({ rows: [], weighIns: [] })
  const [attempt, setAttempt] = useState(0)
  // Les saisies affichées par-dessus la lecture, dans leur ordre ; la copie en ref sert aux
  // fonctions asynchrones, l'état au rendu.
  const [edits, setEdits] = useState<Edit[]>([])
  const editsRef = useRef<Edit[]>([])
  const nextSeq = useRef(0)
  /** Pour chaque chose saisie (weighInKey, tapeKey), le rang de la saisie la plus récente. */
  const newest = useRef(new Map<string, number>())
  /**
   * La dernière lecture réussie, et le rang de la dernière saisie faite à son départ : elle ne peut
   * rien dire des saisies parties après elle.
   */
  const lastRead = useRef<{ read: Read; seqAtStart: number } | null>(null)

  const changeEdits = useCallback((change: (current: Edit[]) => Edit[]) => {
    editsRef.current = change(editsRef.current)
    setEdits(editsRef.current)
  }, [])

  useEffect(() => {
    let active = true
    setLoading(true)
    // Une lecture partie avant une saisie, ou pendant son enregistrement, peut ne pas l'avoir : la
    // saisie reste rejouée sur ce qu'elle lit (garde de révision, comme J2 dans useSessionLog). Une
    // saisie déjà enregistrée au départ de la lecture est dans ce qu'elle lit : elle ne l'est plus.
    // Une saisie en échec reste rejouée, sauf ce que la lecture trouve déjà en base (notInBase).
    const savedAtStart = new Set(editsRef.current.filter((edit) => edit.saved).map((edit) => edit.seq))
    // Une saisie partie après le départ de la lecture n'y est pas, même identique à ce qu'elle lit :
    // la base peut avoir eu entre-temps une autre valeur, enregistrée depuis cet écran.
    const seqAtStart = nextSeq.current
    // Relu aussi au changement de jour, comme la montre : l'écran peut rester ouvert à minuit.
    Promise.all([api.fetchMeasurements(), api.fetchWeighIns(addDays(today, -WEIGH_IN_VIEW_DAYS))])
      .then(([rows, weighIns]) => {
        if (!active) return
        const fresh = { rows, weighIns }
        lastRead.current = { read: fresh, seqAtStart }
        changeEdits((current) =>
          current.flatMap((edit) => {
            // Une saisie à moitié enregistrée laisse deux parts de même rang : seule la part enregistrée part.
            if (edit.saved) return savedAtStart.has(edit.seq) ? [] : [edit]
            return edit.failed && edit.seq <= seqAtStart ? notInBase(edit, fresh) : [edit]
          }),
        )
        setRead(fresh)
        setLoadFailed(false)
        setLoaded(true)
      })
      .catch(() => {
        if (active) setLoadFailed(true)
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [today, attempt, changeEdits])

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
      // Les valeurs telles que la base les gardera : ce qui part, ce qui s'affiche et ce que la
      // relecture compare est le même nombre.
      const tape: Tape = {
        waistCm: asStored(waistCm),
        armCm: asStored(armCm),
        thighCm: asStored(thighCm),
        chestCm: asStored(chestCm),
      }
      const hasTape = [waistCm, armCm, thighCm, chestCm].some((value) => value !== null)
      nextSeq.current += 1
      const seq = nextSeq.current
      const edit: Edit = {
        seq,
        // L'heure vient de l'horloge à l'enregistrement : `date` ne change qu'avec le jour.
        weighIn: weightKg === null ? null : weighInOf({ at: new Date().toISOString(), kg: weightKg, source: 'manuel' }),
        tape: hasTape ? { day: today, tape } : null,
        saved: false,
        failed: false,
      }
      if (edit.weighIn) newest.current.set(weighInKey(edit.weighIn.day), seq)
      if (edit.tape) newest.current.set(tapeKey(edit.tape.day), seq)
      // Optimiste : la saisie s'affiche tout de suite, et recouvre les plus anciennes de la même chose.
      changeEdits((current) => [...current.flatMap((known) => stillShown(known, newest.current)), edit])
      // Comme avant : une nouvelle saisie efface le message d'une lecture ratée. L'historique, que
      // rien n'a encore pu lire, est relu : le réseau est peut-être revenu.
      setLoadFailed(false)
      if (!loaded && !loading) reload()
      const [weighInSent, tapeSent] = await Promise.allSettled([
        edit.weighIn && api.saveWeighIn({ at: edit.weighIn.at, kg: edit.weighIn.kg }),
        edit.tape && api.saveTapeMeasurement(edit.tape.day, tape),
      ])
      const weighInFailed = weighInSent.status === 'rejected'
      const tapeFailed = tapeSent.status === 'rejected'
      changeEdits((current) =>
        current.flatMap((known) => {
          if (known.seq !== seq) return [known]
          // Ce qui est parti est en base, comme une saisie enregistrée ; le reste est en échec. Ni
          // l'un ni l'autre ne repasse sur ce qu'une saisie plus récente, partie pendant l'envoi, a recouvert.
          const sent = { ...known, weighIn: weighInFailed ? null : known.weighIn, tape: tapeFailed ? null : known.tape }
          const lost = { ...known, weighIn: weighInFailed ? known.weighIn : null, tape: tapeFailed ? known.tape : null }
          // Une lecture partie pendant l'envoi, et revenue avant son échec, a pu trouver l'écriture en
          // base, la réponse s'étant perdue : ce qu'elle a déjà n'est pas signalé.
          const read = lastRead.current
          return [
            ...stillShown({ ...sent, saved: true }, newest.current),
            ...stillShown({ ...lost, failed: true }, newest.current).flatMap((edit) =>
              read !== null && seq <= read.seqAtStart ? notInBase(edit, read.read) : [edit],
            ),
          ]
        }),
      )
      return !weighInFailed && !tapeFailed
    },
    [today, changeEdits, loaded, loading, reload],
  )

  // Formatage d'une date par pesée et moyenne glissante : calculés quand les données changent,
  // pas à chaque rendu. Une pesée datée après le jour de l'app (0 h 01, l'app encore à la veille)
  // attend le changement de jour.
  const derived = useMemo(() => {
    const shown = edits.reduce(withEdit, read)
    // Ce qui vaut mesure faite (jours repères, premier jour, nombre) : sans les saisies non enregistrées.
    const kept = edits.filter((edit) => !edit.failed).reduce(withEdit, read)
    const weighInsOf = (state: Read) => state.weighIns.filter((weighIn) => weighIn.day <= today)
    const rowsOf = (state: Read) => state.rows.filter((row) => row.measuredOn <= today)
    const weeklyOf = (rows: Measurement[]) =>
      rows.flatMap((row) => (row.weightKg === null ? [] : [{ day: row.measuredOn, value: row.weightKg }]))
    const waistsOf = (rows: Measurement[]) =>
      rows.flatMap((row) => (row.waistCm === null ? [] : [{ day: row.measuredOn, value: row.waistCm }]))

    const weighIns = weighInsOf(shown)
    const rows = rowsOf(shown)
    const mornings = morningWeighIns(weighIns, weeklyOf(rows))
    const waists = waistsOf(rows)
    const trend = morningTrend(mornings)
    const keptWeighIns = weighInsOf(kept)
    const keptRows = rowsOf(kept)
    const earliest = [...kept.rows.map((row) => row.measuredOn), ...kept.weighIns.map((weighIn) => weighIn.day)].reduce<
      string | null
    >((min, day) => (min === null || day < min ? day : min), null)
    return {
      measurements: shown.rows,
      weighIns: mornings,
      evenings: dailyWeighIns(weighIns, 'soir'),
      lastWeighIn: mornings.at(-1) ?? null,
      lastWeighInDay: latest([...weeklyOf(keptRows).map((point) => point.day), ...keptWeighIns.map((weighIn) => weighIn.day)]),
      trendKgPerWeek: trend === null ? null : round(trend, 2),
      waists,
      waist: waistChange(waists, today),
      lastWaistDay: waistsOf(keptRows).at(-1)?.day ?? null,
      lastScaleDay: latest(keptWeighIns.filter((weighIn) => weighIn.source === 'sante').map((weighIn) => weighIn.day)),
      firstDay: earliest,
      count: kept.rows.length + kept.weighIns.length,
    }
  }, [read, edits, today])

  // Une saisie non enregistrée reste le message à lire, même après une lecture ratée : elle est
  // toujours affichée. Le message disparaît avec elle, quand une ressaisie la recouvre.
  const error = edits.some((edit) => edit.failed) ? SAVE_ERROR : loadFailed ? LOAD_ERROR : null

  return {
    loading,
    error,
    ...derived,
    save,
    reload,
    loaded,
  }
}
