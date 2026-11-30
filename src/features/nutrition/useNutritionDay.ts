import { useCallback, useEffect, useRef, useState } from 'react'
import { dailyProtein, isTargetMet, proteinWeek, type ProteinDay } from '../../lib/domain/protein'
import { addDays, parisDay } from '../../lib/domain/week'
import * as api from './nutritionApi'
import type { Meal, ProteinRecord } from './nutritionApi'

export type NutritionDayState = {
  loading: boolean
  /** Lecture ratée avant toute lecture réussie : toute saisie est refusée, elle écraserait la journée en base. */
  loadFailed: boolean
  retry(): void
  target: number
  quickMeals: Meal[]
  entries: Meal[]
  deviation: boolean
  total: number
  met: boolean
  /** Le dernier changement n'a pas été enregistré ; il reste affiché, et repart à la relecture suivante. */
  saveFailed: boolean
  /** Les 7 jours qui finissent aujourd'hui ; le jour en cours suit les saisies locales. */
  week: ProteinDay[]
  addMeal(meal: Meal): void
  /** Saisie libre, enregistrée comme « Autre repas » ; ignorée si elle n'est pas positive. */
  addGrams(grams: number): void
  removeEntry(index: number): void
  declareDeviation(): void
  saveQuickMeals(meals: Meal[]): void
}

type Day = { entries: Meal[]; deviation: boolean }

/** Journée de protéines : même logique optimiste et mêmes appels que l'ancien écran Protéines. */
export function useNutritionDay(date: Date): NutritionDayState {
  const day = parisDay(date)

  const [loading, setLoading] = useState(true)
  const [loadFailed, setLoadFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const [target, setTarget] = useState(0)
  const [quickMeals, setQuickMeals] = useState<Meal[]>([])
  const [current, setCurrent] = useState<Day>({ entries: [], deviation: false })
  const [range, setRange] = useState<ProteinRecord[]>([])
  const [saveFailed, setSaveFailed] = useState(false)
  // Dernier état connu, pour que deux saisies dans le même instant ne s'écrasent pas.
  const latest = useRef<Day>(current)
  // Une première lecture a réussi : la journée et la cible sont connues, la saisie est permise,
  // même pendant une relecture (retour sur l'écran).
  const loaded = useRef(false)
  // Chaque saisie locale avance le compteur : une relecture partie avant ne l'écrase pas.
  const revision = useRef(0)
  // Journée ou repas récurrents pas encore en base : la relecture les garde et les renvoie.
  const dayUnsaved = useRef(false)
  const mealsUnsaved = useRef(false)
  const targetRef = useRef(0)
  const quickMealsRef = useRef<Meal[]>([])

  /** Écrit la journée entière ; un échec la garde affichée, à renvoyer. */
  const sendDay = useCallback(
    (next: Day) => {
      const proteinG = dailyProtein(next.entries)
      api
        .saveDay({
          day,
          entries: next.entries,
          proteinG,
          targetMet: isTargetMet(proteinG, targetRef.current),
          deviationDeclared: next.deviation,
        })
        .then(
          () => {
            // Une saisie plus récente a pu partir entre-temps : c'est la sienne qui dira l'état.
            if (latest.current !== next) return
            dayUnsaved.current = false
            setSaveFailed(false)
          },
          () => {
            // Idem : la journée entière part à chaque saisie, la plus récente fait foi.
            if (latest.current !== next) return
            dayUnsaved.current = true
            setSaveFailed(true)
          },
        )
    },
    [day],
  )

  const sendQuickMeals = useCallback((meals: Meal[]) => {
    api.saveQuickMeals(meals).then(
      () => {
        if (quickMealsRef.current !== meals) return
        mealsUnsaved.current = false
      },
      () => {
        mealsUnsaved.current = true
        setSaveFailed(true)
      },
    )
  }, [])

  useEffect(() => {
    let active = true
    setLoading(true)
    const startRevision = revision.current
    Promise.all([api.fetchProfile(), api.fetchDay(day), api.fetchNutritionRange(addDays(day, -6), day)])
      .then(([profile, stored, records]) => {
        if (!active) return
        targetRef.current = profile.proteinTargetG
        setTarget(profile.proteinTargetG)
        setRange(records)
        if (mealsUnsaved.current) sendQuickMeals(quickMealsRef.current)
        else {
          quickMealsRef.current = profile.quickMeals
          setQuickMeals(profile.quickMeals)
        }
        // La journée lue ne remplace pas une saisie faite depuis, ni une saisie pas encore en base.
        if (revision.current === startRevision && !dayUnsaved.current) {
          const fresh = { entries: stored?.entries ?? [], deviation: stored?.deviationDeclared ?? false }
          latest.current = fresh
          setCurrent(fresh)
        } else if (dayUnsaved.current) {
          sendDay(latest.current)
        }
        loaded.current = true
        setLoadFailed(false)
        setLoading(false)
      })
      .catch(() => {
        if (!active) return
        // Après une première lecture réussie, une relecture ratée garde l'écran et la saisie.
        if (!loaded.current) setLoadFailed(true)
        setLoading(false)
      })
    return () => {
      active = false
    }
  }, [day, attempt, sendDay, sendQuickMeals])

  /** Optimiste : l'état change tout de suite, l'échec d'écriture se signale après. */
  const persist = useCallback(
    (update: (previous: Day) => Day) => {
      if (!loaded.current) return
      const next = update(latest.current)
      latest.current = next
      revision.current += 1
      setCurrent(next)
      setSaveFailed(false)
      sendDay(next)
    },
    [sendDay],
  )

  const total = dailyProtein(current.entries)
  const met = isTargetMet(total, target)

  return {
    loading,
    loadFailed,
    retry: useCallback(() => setAttempt((count) => count + 1), []),
    target,
    quickMeals,
    entries: current.entries,
    deviation: current.deviation,
    total,
    met,
    saveFailed,
    week: proteinWeek(
      [...range.filter((record) => record.day !== day), { day, proteinG: total, targetMet: met }],
      day,
    ),
    addMeal: (meal) => persist((previous) => ({ ...previous, entries: [...previous.entries, meal] })),
    addGrams: (grams) => {
      if (!(grams > 0)) return
      persist((previous) => ({ ...previous, entries: [...previous.entries, { label: 'Autre repas', grams }] }))
    },
    removeEntry: (index) =>
      persist((previous) => ({ ...previous, entries: previous.entries.filter((_, other) => other !== index) })),
    declareDeviation: () => persist((previous) => ({ ...previous, deviation: true })),
    saveQuickMeals: (meals) => {
      if (!loaded.current) return
      quickMealsRef.current = meals
      setQuickMeals(meals)
      setSaveFailed(false)
      sendQuickMeals(meals)
    },
  }
}
