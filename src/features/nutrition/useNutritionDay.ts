import { useCallback, useContext, useEffect, useState, useSyncExternalStore } from 'react'
import {
  dailyProtein,
  isMealTime,
  isTargetMet,
  mealTimeFor,
  proteinWeek,
  sameEntry,
  type ProteinDay,
} from '../../lib/domain/protein'
import { parisDay } from '../../lib/domain/week'
import type { Meal, MealEntry } from './nutritionApi'
import { createNutritionDays, NutritionDaysContext } from './nutritionDays'

export type NutritionDayState = {
  loading: boolean
  /** Lecture ratée avant toute lecture réussie : toute saisie est refusée, elle écraserait la journée en base. */
  loadFailed: boolean
  /** Une première lecture a réussi : la saisie est permise, même pendant une relecture. */
  loaded: boolean
  retry(): void
  target: number
  quickMeals: Meal[]
  entries: MealEntry[]
  deviation: boolean
  total: number
  met: boolean
  /** Le dernier changement n'a pas été enregistré ; il reste affiché, et repart à la relecture suivante. */
  saveFailed: boolean
  /** Les 7 jours qui finissent aujourd'hui ; le jour en cours suit les saisies locales. */
  week: ProteinDay[]
  /** Faux si la saisie est refusée : la journée n'est pas encore lue, la lecture repart. */
  addMeal(meal: Meal): boolean
  /** Saisie libre, enregistrée comme « Autre repas » ; ignorée (faux) si elle n'est pas positive. */
  addGrams(grams: number): boolean
  removeEntry(index: number): boolean
  /**
   * Heure « HH:MM » du repas `opened`, à sa place `index` dans la liste enregistrée (heure des repas,
   * 11/12/2026). Faux, sans rien écrire, si l'heure est mal formée ou si cette place ne porte plus ce
   * repas (journée relue entre-temps) ; une heure inchangée n'écrit rien.
   */
  setEntryTime(index: number, opened: MealEntry, time: string): boolean
  declareDeviation(): boolean
  /** Faux tant que la liste n'a jamais été lue. */
  saveQuickMeals(meals: Meal[]): boolean
}

/**
 * Journée de protéines : même logique optimiste et mêmes appels que l'ancien écran Protéines.
 * Dans la coquille, tous les écrans d'un même jour partagent une seule copie de la journée :
 * une saisie faite sur l'un ne peut plus être effacée par la copie périmée d'un autre.
 */
export function useNutritionDay(date: Date): NutritionDayState {
  const day = parisDay(date)
  const shared = useContext(NutritionDaysContext)
  const [own] = useState(createNutritionDays)
  const days = shared ?? own
  const store = days.day(day)
  const snapshot = useSyncExternalStore(store.subscribe, store.getSnapshot)
  const [attempt, setAttempt] = useState(0)

  // Chaque écran relit la journée en s'ouvrant, au changement de jour et à chaque « Réessayer ».
  useEffect(() => {
    store.read()
  }, [store, attempt])

  // En quittant une journée (écran fermé, changement de jour), ce qui n'a pas été enregistré
  // repart vers cette journée-là, jamais vers celle du lendemain. La liste commune repart avec
  // la lecture suivante, pour que son échec se voie sur l'écran qui relit.
  useEffect(() => () => store.resendUnsavedDay(), [store])

  // Au retour du réseau et dans l'app, ce qui n'a pas été enregistré repart, la veille comprise.
  useEffect(() => days.watch(), [days])

  const { current, target, range } = snapshot
  const total = dailyProtein(current.entries)
  const met = isTargetMet(total, target)

  // Un repas ajouté maintenant prend l'heure de Paris, si la journée est bien celle d'aujourd'hui ;
  // un repas récurrent est un modèle, il n'apporte jamais d'heure (heure des repas, 11/12/2026).
  const entryOf = (meal: Meal): MealEntry => {
    const time = mealTimeFor(new Date(), day)
    return time ? { label: meal.label, grams: meal.grams, time } : { label: meal.label, grams: meal.grams }
  }

  return {
    loading: snapshot.loading,
    loadFailed: snapshot.loadFailed,
    loaded: snapshot.loaded,
    retry: useCallback(() => setAttempt((count) => count + 1), []),
    target,
    quickMeals: snapshot.quickMeals,
    entries: current.entries,
    deviation: current.deviation,
    total,
    met,
    saveFailed: snapshot.saveFailed,
    week: proteinWeek(
      [...range.filter((record) => record.day !== day), { day, proteinG: total, targetMet: met }],
      day,
    ),
    addMeal: (meal) => store.persist((previous) => ({ ...previous, entries: [...previous.entries, entryOf(meal)] })),
    addGrams: (grams) => {
      if (!(grams > 0)) return false
      return store.persist((previous) => ({
        ...previous,
        entries: [...previous.entries, entryOf({ label: 'Autre repas', grams })],
      }))
    },
    removeEntry: (index) =>
      store.persist((previous) => ({ ...previous, entries: previous.entries.filter((_, other) => other !== index) })),
    setEntryTime: (index, opened, time) => {
      if (!isMealTime(time)) return false
      // La journée a pu être relue depuis l'ouverture de la feuille : l'heure ne va jamais sur un
      // autre repas que celui choisi. Même vérification que l'écriture, sur le même état.
      const entry: MealEntry | undefined = store.getSnapshot().current.entries[index]
      if (entry === undefined || !sameEntry(entry, opened)) return false
      if (entry.time === time) return true
      return store.persist((previous) => ({
        ...previous,
        entries: previous.entries.map((other, position) => (position === index ? { ...other, time } : other)),
      }))
    },
    declareDeviation: () => store.persist((previous) => ({ ...previous, deviation: true })),
    saveQuickMeals: (meals) => store.saveQuickMeals(meals),
  }
}
