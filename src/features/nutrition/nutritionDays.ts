import { createContext } from 'react'
import { dailyProtein, isTargetMet } from '../../lib/domain/protein'
import { addDays } from '../../lib/domain/week'
import * as api from './nutritionApi'
import type { Meal, MealEntry, ProteinRecord } from './nutritionApi'

export type Day = { entries: MealEntry[]; deviation: boolean }

/** Ce que tous les écrans d'une même journée affichent. */
export type DaySnapshot = {
  loading: boolean
  /** Lecture ratée avant toute lecture réussie : toute saisie est refusée, elle écraserait la journée en base. */
  loadFailed: boolean
  /** Une première lecture a réussi : la saisie est permise, même pendant une relecture. */
  loaded: boolean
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
  /**
   * Optimiste : l'état change tout de suite, l'échec d'écriture se signale après. Faux avant la
   * première lecture réussie : rien ne change, et la lecture repart pour qu'on puisse réessayer.
   */
  persist(update: (previous: Day) => Day): boolean
  /** Faux tant que la liste n'a jamais été lue : elle écraserait celle du profil. */
  saveQuickMeals(meals: Meal[]): boolean
  /** L'écart vient d'être enregistré ailleurs (l'assistant) : les écritures suivantes le gardent. */
  noteDeviationDeclared(): void
  /**
   * Renvoie ce qui n'a pas encore été enregistré : la journée vers ce jour-là, et la liste des repas
   * récurrents. Une écriture encore en route dira elle-même si elle est passée.
   */
  resendUnsaved(): void
  /** Renvoie seulement la journée : la liste commune repart de l'écran qui relit, son échec s'y voit. */
  resendUnsavedDay(): void
}

/** Les journées ouvertes dans l'app : une seule copie par jour, quel que soit l'écran. */
export type NutritionDays = {
  day(day: string): DayStore
  noteDeviationDeclared(day: string): void
  /**
   * Au retour du réseau et au retour dans l'app, renvoie ce qu'aucune journée n'a pu enregistrer,
   * celles des jours précédents comprises. Chaque écran s'y abonne ; l'écoute n'est posée qu'une fois.
   */
  watch(): () => void
}

/**
 * Les repas récurrents, rangés dans le profil : une seule liste pour toute l'app, quel que soit
 * le jour, pour qu'un changement pas encore en base survive au changement de jour.
 */
type QuickMeals = {
  meals: Meal[]
  /** Une lecture a réussi, quel que soit le jour : enregistrer la liste ne peut plus écraser celle du profil. */
  read: boolean
  /** Chaque changement local avance le compteur : une relecture partie avant ne l'écrase pas. */
  revision: number
  /** Écritures parties, encore sans réponse. */
  writes: number
  /** La dernière liste partie, encore sans réponse : elle ne repart pas en double. */
  sending: Meal[] | null
  /** La liste affichée n'est pas en base : la relecture la garde et la renvoie. */
  unsaved: boolean
  /**
   * Chaque journée ouverte y montre ce que devient la liste commune : son échec, comme sa réussite,
   * se voit sur l'écran affiché, même quand c'est la veille qui l'a renvoyée (reprise après minuit).
   */
  shown: Set<(failed: boolean) => void>
}

/**
 * `resendOtherDays` : la journée pas enregistrée des autres jours repart à chaque lecture de celui-ci,
 * et à chacune de ses écritures réussies, journée ou liste des repas récurrents.
 */
function createDayStore(day: string, quick: QuickMeals, resendOtherDays: () => void): DayStore {
  const listeners = new Set<() => void>()
  let snapshot: DaySnapshot = {
    loading: true,
    loadFailed: false,
    loaded: false,
    target: 0,
    quickMeals: quick.meals,
    current: { entries: [], deviation: false },
    range: [],
    // Ouverte après l'échec de la liste commune (la veille l'a renvoyée à la reprise), la journée
    // le montre aussi, tant que rien ne la renvoie.
    saveFailed: quick.unsaved && quick.sending !== quick.meals,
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
  // La dernière journée partie, encore sans réponse : elle ne repart pas en double.
  let sending: Day | null = null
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

  // Le message ne retombe que si la journée elle-même est en base, ou en route.
  quick.shown.add((failed) => update({ saveFailed: failed || (dayUnsaved && sending !== latest) }))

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
    sending = next
    request.then(
      () => {
        writes -= 1
        if (sending === next) sending = null
        // Le réseau passe : ce qu'un autre jour (la veille, dont le renvoi de la reprise s'est perdu)
        // ou la liste commune n'a pas pu enregistrer repart maintenant, sans attendre une relecture ;
        // un échec de la liste se voit alors sur cet écran.
        resendOtherDays()
        if (quick.unsaved && quick.sending !== quick.meals) sendQuickMeals(quick.meals)
        // Une saisie plus récente a pu partir entre-temps : c'est la sienne qui dira l'état.
        if (latest !== next) return
        dayUnsaved = false
        update({ saveFailed: false })
      },
      () => {
        writes -= 1
        if (sending === next) sending = null
        if (latest !== next) return
        dayUnsaved = true
        update({ saveFailed: true })
      },
    )
  }

  function sendQuickMeals(meals: Meal[]) {
    const request = api.saveQuickMeals(meals)
    quick.writes += 1
    quick.sending = meals
    request.then(
      () => {
        quick.writes -= 1
        if (quick.sending === meals) quick.sending = null
        // Le réseau passe : une journée pas en base, celle-ci ou une autre, repart maintenant, comme
        // après une écriture réussie de la journée, sans attendre le retour dans l'app.
        resendDay()
        resendOtherDays()
        if (quick.meals !== meals) return
        quick.unsaved = false
        quick.shown.forEach((show) => show(false))
      },
      () => {
        quick.writes -= 1
        if (quick.sending === meals) quick.sending = null
        // Comme pour la journée : seul l'échec de la liste la plus récente compte.
        if (quick.meals !== meals) return
        quick.unsaved = true
        quick.shown.forEach((show) => show(true))
      },
    )
  }

  /** Renvoie la journée qui n'est pas en base, sauf si elle est déjà en route. */
  function resendDay() {
    if (dayUnsaved && sending !== latest) sendDay(latest)
  }

  /** Renvoie la journée et la liste qui ne sont pas en base, sauf si elles sont déjà en route. */
  function resend() {
    resendDay()
    if (quick.unsaved && quick.sending !== quick.meals) sendQuickMeals(quick.meals)
  }

  /** Saisie refusée avant la première lecture réussie : la lecture repart, pour qu'on puisse réessayer. */
  function refuse(): false {
    if (!snapshot.loading) store.read()
    return false
  }

  function persist(change: (previous: Day) => Day): boolean {
    if (!loaded) return refuse()
    const next = change(latest)
    latest = next
    revision += 1
    update({ current: next, saveFailed: false })
    sendDay(next)
    return true
  }

  const store: DayStore = {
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
      // Le réseau est peut-être revenu : ce qu'un autre jour, la veille surtout, n'a pas pu
      // enregistrer repart vers son propre jour. La liste commune repart d'ici, une fois lue.
      resendOtherDays()
      Promise.all([api.fetchProfile(), api.fetchDay(day), api.fetchNutritionRange(addDays(day, -6), day)]).then(
        ([profile, stored, records]) => {
          if (seq !== lastRead) return
          target = profile.proteinTargetG
          // Ce qui est lu ne remplace que ce qui était déjà en base au départ et n'a pas changé
          // depuis ; ce qui n'est pas en base reste affiché et repart.
          if (mealsInBase && quick.revision === startMeals) quick.meals = profile.quickMeals
          quick.read = true
          if (dayInBase && revision === startRevision) {
            latest = {
              entries: stored?.entries ?? [],
              deviation: (stored?.deviationDeclared ?? false) || deviationNoted,
            }
          }
          resend()
          // La lecture est passée : les autres jours dont le renvoi a échoué pendant qu'elle lisait
          // repartent aussi.
          resendOtherDays()
          loaded = true
          update({ target, quickMeals: quick.meals, range: records, current: latest, loadFailed: false, loaded, loading: false })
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
      // La liste est la même pour tous les jours : il suffit qu'elle ait été lue une fois, même la
      // veille ; la journée en cours de lecture n'y change rien.
      if (!quick.read) return refuse()
      quick.meals = meals
      quick.revision += 1
      // La liste ne réécrit pas la journée : une journée pas en base, que rien ne renvoie, reste signalée.
      update({ quickMeals: meals, saveFailed: dayUnsaved && sending !== latest })
      sendQuickMeals(meals)
      return true
    },
    noteDeviationDeclared() {
      deviationNoted = true
      // Réécrit la journée avec l'écart, saisies en attente comprises ; avant la première
      // lecture, c'est elle qui l'apportera.
      if (loaded && !latest.deviation) persist((previous) => ({ ...previous, deviation: true }))
    },
    resendUnsaved() {
      if (loaded) resend()
    },
    resendUnsavedDay() {
      if (loaded) resendDay()
    },
  }
  return store
}

export function createNutritionDays(): NutritionDays {
  const stores = new Map<string, DayStore>()
  const quick: QuickMeals = { meals: [], read: false, revision: 0, writes: 0, sending: null, unsaved: false, shown: new Set() }
  // Une journée pas enregistrée, celle de la veille surtout, repart vers son propre jour jusqu'à ce
  // que ça passe, tant que l'app tourne. Seules des écritures partent : une relecture d'une journée
  // affichée remplacerait le détail Protéines par son squelette, clavier compris.
  const resendAll = () => stores.forEach((store) => store.resendUnsaved())
  const resendOnReturn = () => {
    if (document.visibilityState === 'visible') resendAll()
  }
  let watchers = 0
  function dayStore(day: string): DayStore {
    let store = stores.get(day)
    if (!store) {
      store = createDayStore(day, quick, () => stores.forEach((other, key) => key !== day && other.resendUnsavedDay()))
      stores.set(day, store)
    }
    return store
  }
  return {
    day: dayStore,
    noteDeviationDeclared: (day) => dayStore(day).noteDeviationDeclared(),
    watch() {
      watchers += 1
      if (watchers === 1) {
        window.addEventListener('online', resendAll)
        document.addEventListener('visibilitychange', resendOnReturn)
      }
      return () => {
        watchers -= 1
        if (watchers > 0) return
        window.removeEventListener('online', resendAll)
        document.removeEventListener('visibilitychange', resendOnReturn)
      }
    },
  }
}

/**
 * Les journées partagées par la coquille. Sans fournisseur (un écran testé seul), chaque
 * appel de useNutritionDay garde ses propres journées.
 */
export const NutritionDaysContext = createContext<NutritionDays | null>(null)
