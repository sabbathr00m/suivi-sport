import { createContext } from 'react'
import { dailyProtein, isTargetMet } from '../../lib/domain/protein'
import { addDays } from '../../lib/domain/week'
import * as api from './nutritionApi'
import type { Meal, ProteinRecord } from './nutritionApi'

export type Day = { entries: Meal[]; deviation: boolean }

/** Ce que tous les écrans d'une même journée affichent. */
export type DaySnapshot = {
  loading: boolean
  /** Lecture ratée avant toute lecture réussie : toute saisie est refusée, elle écraserait la journée en base. */
  loadFailed: boolean
  target: number
  quickMeals: Meal[]
  current: Day
  /** Les journées lues sur les 7 jours qui finissent ce jour-là. */
  range: ProteinRecord[]
  /** Le dernier changement n'a pas été enregistré ; il reste affiché, et repart à la relecture suivante. */
  saveFailed: boolean
}

/** Une journée de protéines, partagée par tous les écrans qui la montrent. */
export type DayStore = {
  readonly day: string
  subscribe(listener: () => void): () => void
  getSnapshot(): DaySnapshot
  /** Relit la journée ; seule la relecture la plus récente fait foi. */
  read(): void
  /** Optimiste : l'état change tout de suite, l'échec d'écriture se signale après. */
  persist(update: (previous: Day) => Day): void
  saveQuickMeals(meals: Meal[]): void
  /** L'écart vient d'être enregistré ailleurs (l'assistant) : les écritures suivantes le gardent. */
  noteDeviationDeclared(): void
  /** Renvoie ce qui n'a pas encore été enregistré : la journée vers ce jour-là, et la liste des repas récurrents. */
  resendUnsaved(): void
}

/** Les journées ouvertes dans l'app : une seule copie par jour, quel que soit l'écran. */
export type NutritionDays = {
  day(day: string): DayStore
  noteDeviationDeclared(day: string): void
}

/**
 * Les repas récurrents, rangés dans le profil : une seule liste pour toute l'app, quel que soit
 * le jour, pour qu'un changement pas encore en base survive au changement de jour.
 */
type QuickMeals = {
  meals: Meal[]
  /** Chaque changement local avance le compteur : une relecture partie avant ne l'écrase pas. */
  revision: number
  /** Écritures parties, encore sans réponse. */
  writes: number
  /** La liste affichée n'est pas en base : la relecture la garde et la renvoie. */
  unsaved: boolean
}

function createDayStore(day: string, quick: QuickMeals): DayStore {
  const listeners = new Set<() => void>()
  let snapshot: DaySnapshot = {
    loading: true,
    loadFailed: false,
    target: 0,
    quickMeals: quick.meals,
    current: { entries: [], deviation: false },
    range: [],
    saveFailed: false,
  }
  // Dernier état connu, pour que deux saisies dans le même instant ne s'écrasent pas.
  let latest: Day = snapshot.current
  // Une première lecture a réussi : la journée et la cible sont connues, la saisie est permise,
  // même pendant une relecture.
  let loaded = false
  // Chaque saisie locale avance le compteur : une relecture partie avant ne l'écrase pas.
  let revision = 0
  // Écritures de la journée parties, encore sans réponse.
  let writes = 0
  // Seule la relecture la plus récente s'applique, comme si les précédentes n'avaient pas eu lieu.
  let lastRead = 0
  // Journée pas encore en base : la relecture la garde et la renvoie.
  let dayUnsaved = false
  // Un écart enregistré par l'assistant : l'app ne sait pas l'annuler, il reste acquis.
  let deviationNoted = false
  let target = 0

  function update(patch: Partial<DaySnapshot>) {
    snapshot = { ...snapshot, ...patch }
    listeners.forEach((listener) => listener())
  }

  /** Écrit la journée entière ; un échec la garde affichée, à renvoyer. */
  function sendDay(next: Day) {
    const proteinG = dailyProtein(next.entries)
    const request = api.saveDay({
      day,
      entries: next.entries,
      proteinG,
      targetMet: isTargetMet(proteinG, target),
      deviationDeclared: next.deviation,
    })
    writes += 1
    request.then(
      () => {
        writes -= 1
        // Une saisie plus récente a pu partir entre-temps : c'est la sienne qui dira l'état.
        if (latest !== next) return
        dayUnsaved = false
        update({ saveFailed: false })
      },
      () => {
        writes -= 1
        if (latest !== next) return
        dayUnsaved = true
        update({ saveFailed: true })
      },
    )
  }

  function sendQuickMeals(meals: Meal[]) {
    const request = api.saveQuickMeals(meals)
    quick.writes += 1
    request.then(
      () => {
        quick.writes -= 1
        if (quick.meals !== meals) return
        quick.unsaved = false
      },
      () => {
        quick.writes -= 1
        // Comme pour la journée : seul l'échec de la liste la plus récente compte.
        if (quick.meals !== meals) return
        quick.unsaved = true
        update({ saveFailed: true })
      },
    )
  }

  function persist(change: (previous: Day) => Day) {
    if (!loaded) return
    const next = change(latest)
    latest = next
    revision += 1
    update({ current: next, saveFailed: false })
    sendDay(next)
  }

  return {
    day,
    subscribe(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    getSnapshot: () => snapshot,
    read() {
      const seq = ++lastRead
      const startRevision = revision
      const startMeals = quick.revision
      // La base avait-elle déjà ce qui est affiché au départ de la lecture ? Une écriture encore en
      // route, ou en échec, a pu y arriver après la lecture : ce que celle-ci trouve serait d'avant.
      const dayInBase = writes === 0 && !dayUnsaved
      const mealsInBase = quick.writes === 0 && !quick.unsaved
      update({ loading: true })
      Promise.all([api.fetchProfile(), api.fetchDay(day), api.fetchNutritionRange(addDays(day, -6), day)]).then(
        ([profile, stored, records]) => {
          if (seq !== lastRead) return
          target = profile.proteinTargetG
          // Ce qui est lu ne remplace que ce qui était déjà en base au départ et n'a pas changé
          // depuis ; ce qui n'est pas en base reste affiché et repart.
          if (mealsInBase && quick.revision === startMeals) quick.meals = profile.quickMeals
          else if (quick.unsaved) sendQuickMeals(quick.meals)
          if (dayInBase && revision === startRevision) {
            latest = {
              entries: stored?.entries ?? [],
              deviation: (stored?.deviationDeclared ?? false) || deviationNoted,
            }
          } else if (dayUnsaved) {
            sendDay(latest)
          }
          loaded = true
          update({ target, quickMeals: quick.meals, range: records, current: latest, loadFailed: false, loading: false })
        },
        () => {
          if (seq !== lastRead) return
          // Après une première lecture réussie, une relecture ratée garde l'écran et la saisie.
          update({ loadFailed: !loaded, loading: false })
        },
      )
    },
    persist,
    saveQuickMeals(meals) {
      if (!loaded) return
      quick.meals = meals
      quick.revision += 1
      update({ quickMeals: meals, saveFailed: false })
      sendQuickMeals(meals)
    },
    noteDeviationDeclared() {
      deviationNoted = true
      // Réécrit la journée avec l'écart, saisies en attente comprises ; avant la première
      // lecture, c'est elle qui l'apportera.
      if (loaded && !latest.deviation) persist((previous) => ({ ...previous, deviation: true }))
    },
    resendUnsaved() {
      if (!loaded) return
      if (dayUnsaved) sendDay(latest)
      if (quick.unsaved) sendQuickMeals(quick.meals)
    },
  }
}

export function createNutritionDays(): NutritionDays {
  const stores = new Map<string, DayStore>()
  const quick: QuickMeals = { meals: [], revision: 0, writes: 0, unsaved: false }
  function dayStore(day: string): DayStore {
    let store = stores.get(day)
    if (!store) {
      store = createDayStore(day, quick)
      stores.set(day, store)
    }
    return store
  }
  return {
    day: dayStore,
    noteDeviationDeclared: (day) => dayStore(day).noteDeviationDeclared(),
  }
}

/**
 * Les journées partagées par la coquille. Sans fournisseur (un écran testé seul), chaque
 * appel de useNutritionDay garde ses propres journées.
 */
export const NutritionDaysContext = createContext<NutritionDays | null>(null)
