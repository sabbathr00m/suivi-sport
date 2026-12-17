import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import type { ProgramDay, ProgramExercise, SessionLog, SessionSet } from '../../../src/features/session/types'

const hook = vi.hoisted(() => ({ value: null as unknown as SessionLog, spy: vi.fn() }))

vi.mock('../../../src/features/session/useSessionLog', () => ({
  useSessionLog: (date: Date) => {
    hook.spy(date)
    return hook.value
  },
}))

import { SessionMode } from '../../../src/features/session/SessionMode'

const exercise = (overrides: Partial<ProgramExercise>): ProgramExercise => ({
  exerciseId: 'ex',
  name: 'Exercice',
  position: 1,
  targetSets: 4,
  targetReps: 10,
  unit: 'reps',
  tracksLoad: true,
  equipment: 'Machine',
  note: null,
  lastLoad: null,
  suggestedLoad: null,
  ...overrides,
})

const monday: ProgramDay = {
  id: 'd1',
  name: 'Bas du corps A',
  weekday: 1,
  exercises: [
    exercise({ exerciseId: 'presse', name: 'Presse à cuisses', lastLoad: 40 }),
    exercise({ exerciseId: 'curl', name: 'Leg curl allongé', position: 2, targetSets: 3, targetReps: 12 }),
    exercise({
      exerciseId: 'planche',
      name: 'Gainage planche',
      position: 3,
      targetSets: 3,
      targetReps: 40,
      unit: 'seconds',
      tracksLoad: false,
    }),
  ],
}

// Lundi 16 novembre 2026, 19 h à Paris ; le mardi, juste après minuit.
const mondayDate = new Date('2026-11-16T18:00:00Z')
const tuesdayDate = new Date('2026-11-16T23:05:00Z')
const logSet = vi.fn()
const reload = vi.fn()
const retryFailed = vi.fn()
const updateSet = vi.fn()
const deleteLastSet = vi.fn()
const endSession = vi.fn()
const onBack = vi.fn()
const onOpenAssistant = vi.fn()

function setHook(overrides: Partial<SessionLog>) {
  hook.value = {
    loading: false,
    error: false,
    reload,
    day: monday,
    sets: [],
    logSet,
    retryFailed,
    updateSet,
    deleteLastSet,
    deleteError: null,
    ended: false,
    endSession,
    lastSetAt: null,
    queuedElsewhere: 0,
    earlierSent: 0,
    ...overrides,
  }
}

let nextKey = 0
const sets = (exerciseId: string, count: number, sync: SessionSet['sync'] = 'synced'): SessionSet[] =>
  Array.from({ length: count }, (_, index) => ({
    key: `k${++nextKey}`,
    exerciseId,
    setNumber: index + 1,
    loadKg: 40,
    reps: 10,
    sync,
  }))

const show = (date = mondayDate) =>
  render(<SessionMode date={date} onBack={onBack} onOpenAssistant={onOpenAssistant} />)

beforeEach(() => {
  ;[logSet, reload, retryFailed, updateSet, deleteLastSet, endSession, onBack, onOpenAssistant, hook.spy].forEach((fn) =>
    fn.mockReset(),
  )
  logSet.mockResolvedValue(undefined)
  updateSet.mockResolvedValue(undefined)
  deleteLastSet.mockResolvedValue(undefined)
  setHook({})
  // L'exercice choisi est gardé sur l'appareil : chaque test part d'un appareil vierge.
  localStorage.clear()
})

afterEach(() => {
  vi.restoreAllMocks()
})

test('affiche l’exercice en cours et sa cible', () => {
  show()

  expect(screen.getByRole('heading', { level: 1, name: 'Bas du corps A' })).toBeInTheDocument()
  expect(screen.getByText('Exercice 1 sur 3')).toBeInTheDocument()
  expect(screen.getByRole('heading', { level: 2, name: 'Presse à cuisses' })).toBeInTheDocument()
  expect(screen.getByText('4 séries de 10 répétitions')).toBeInTheDocument()
})

test('rappelle la dernière charge, ou la première fois', async () => {
  const user = userEvent.setup()
  show()

  expect(screen.getByText(/Dernière fois : 40 kg/)).toBeInTheDocument()
  await user.click(within(screen.getByRole('list', { name: 'À suivre' })).getByRole('button', { name: /Leg curl allongé/ }))
  expect(screen.getByText(/Première fois/)).toBeInTheDocument()
})

test('préremplit la charge proposée', () => {
  setHook({
    day: { ...monday, exercises: [exercise({ exerciseId: 'presse', name: 'Presse à cuisses', lastLoad: 40, suggestedLoad: 42.5 })] },
  })

  show()

  expect(screen.getByRole('button', { name: 'Charge : 42,5 kg' })).toBeInTheDocument()
})

test('valider envoie la série affichée', async () => {
  const user = userEvent.setup()
  show()

  await user.click(screen.getByRole('button', { name: 'Valider la série 1' }))

  expect(logSet).toHaveBeenCalledWith({ exerciseId: 'presse', loadKg: 40, reps: 10 })
})

test('+ et − par pas de 2,5 kg et d’une répétition', async () => {
  const user = userEvent.setup()
  show()

  await user.click(screen.getByRole('button', { name: 'Augmenter la charge' }))
  await user.click(screen.getByRole('button', { name: 'Diminuer les répétitions' }))
  expect(screen.getByText('par pas de 2,5 kg')).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Valider la série 1' }))

  expect(logSet).toHaveBeenCalledWith({ exerciseId: 'presse', loadKg: 42.5, reps: 9 })
})

test('les réglages restent d’une série à l’autre', async () => {
  const user = userEvent.setup()
  const view = show()
  await user.click(screen.getByRole('button', { name: 'Augmenter la charge' }))
  await user.click(screen.getByRole('button', { name: 'Valider la série 1' }))

  setHook({ sets: sets('presse', 1) })
  view.rerender(<SessionMode date={mondayDate} onBack={onBack} onOpenAssistant={onOpenAssistant} />)

  expect(screen.getByRole('button', { name: 'Charge : 42,5 kg' })).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Valider la série 2' })).toBeInTheDocument()
})

test('exercice en secondes par pas de 5 s, sans charge', async () => {
  const user = userEvent.setup()
  setHook({ sets: [...sets('presse', 4), ...sets('curl', 3)] })
  show()

  expect(screen.getByRole('heading', { level: 2, name: 'Gainage planche' })).toBeInTheDocument()
  expect(screen.getByText('3 séries de 40 s')).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: /Charge/ })).not.toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Augmenter la durée' }))
  await user.click(screen.getByRole('button', { name: 'Valider la série 1' }))

  expect(logSet).toHaveBeenCalledWith({ exerciseId: 'planche', loadKg: null, reps: 45 })
})

test.each(['0', '-5', ''])('une charge nulle ou négative (%s) saisie au clavier est refusée', async (load) => {
  const user = userEvent.setup()
  show()

  await user.click(screen.getByRole('button', { name: 'Charge : 40 kg' }))
  const field = screen.getByRole('textbox', { name: 'la charge' })
  await user.clear(field)
  if (load) await user.type(field, load)
  await user.click(screen.getByRole('button', { name: 'Valider la série 1' }))

  expect(screen.getByRole('alert')).toHaveTextContent('La charge doit être supérieure à 0 kg.')
  expect(logSet).not.toHaveBeenCalled()
})

test('zéro répétition est refusée', async () => {
  const user = userEvent.setup()
  show()

  await user.click(screen.getByRole('button', { name: 'Répétitions : 10 rép.' }))
  const field = screen.getByRole('textbox', { name: 'les répétitions' })
  await user.clear(field)
  await user.type(field, '0')
  await user.click(screen.getByRole('button', { name: 'Valider la série 1' }))

  expect(screen.getByRole('alert')).toHaveTextContent('Le nombre de répétitions doit être un entier supérieur à 0.')
  expect(logSet).not.toHaveBeenCalled()
})

test('saisie au clavier avec une virgule décimale', async () => {
  const user = userEvent.setup()
  show()

  await user.click(screen.getByRole('button', { name: 'Charge : 40 kg' }))
  const field = screen.getByRole('textbox', { name: 'la charge' })
  await user.clear(field)
  await user.type(field, '42,5{Enter}')
  expect(screen.getByRole('button', { name: 'Charge : 42,5 kg' })).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Valider la série 1' }))

  expect(logSet).toHaveBeenCalledWith({ exerciseId: 'presse', loadKg: 42.5, reps: 10 })
})

test('les séries faites se lisent dans les pastilles', () => {
  setHook({ sets: sets('presse', 2) })
  show()

  expect(screen.getByRole('button', { name: 'Série 1, faite' })).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Série 2, faite' })).toBeInTheDocument()
  expect(screen.getByLabelText('Série 3, en cours')).toBeInTheDocument()
  expect(screen.getByLabelText('Série 4, à venir')).toBeInTheDocument()
  expect(screen.getByText('Série 3 sur 4')).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Valider la série 3' })).toBeInTheDocument()
})

test('après la dernière série prévue, l’exercice suivant devient l’exercice en cours', () => {
  setHook({ sets: sets('presse', 4) })
  show()

  expect(screen.getByRole('heading', { level: 2, name: 'Leg curl allongé' })).toBeInTheDocument()
  expect(screen.getByText('Exercice 2 sur 3')).toBeInTheDocument()
  // L'exercice terminé reste dans la liste, replié, avec son résumé.
  expect(within(screen.getByRole('list', { name: 'À suivre' })).getByRole('button', { name: /Presse à cuisses, fait/ })).toBeInTheDocument()
})

test('toucher un exercice de la liste en fait l’exercice en cours', async () => {
  const user = userEvent.setup()
  show()

  await user.click(within(screen.getByRole('list', { name: 'À suivre' })).getByRole('button', { name: /Gainage planche/ }))

  expect(screen.getByRole('heading', { level: 2, name: 'Gainage planche' })).toBeInTheDocument()
  expect(screen.getByText('Exercice 3 sur 3')).toBeInTheDocument()
})

test('revenir sur un exercice terminé permet une série en plus', async () => {
  const user = userEvent.setup()
  setHook({ sets: sets('presse', 4) })
  show()

  await user.click(within(screen.getByRole('list', { name: 'À suivre' })).getByRole('button', { name: /Presse à cuisses/ }))

  expect(screen.getByRole('button', { name: 'Valider la série 5' })).toBeInTheDocument()
})

test('une série non synchronisée se signale et se renvoie', async () => {
  const user = userEvent.setup()
  setHook({ sets: sets('presse', 1, 'failed') })
  show()

  expect(screen.getByRole('button', { name: 'Série 1, non synchronisée' })).toBeInTheDocument()
  expect(screen.getByText('1 série en attente')).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Renvoyer' }))

  expect(retryFailed).toHaveBeenCalled()
})

test('l’assistant s’ouvre sur l’exercice en cours', async () => {
  const user = userEvent.setup()
  show()

  await user.click(screen.getByRole('button', { name: 'Assistant' }))

  expect(onOpenAssistant).toHaveBeenCalledWith({
    kind: 'session',
    day: '2026-11-16',
    programDayId: 'd1',
    sessionName: 'Bas du corps A',
    exerciseId: 'presse',
  })
})

test('haltères : la charge est celle d’un haltère', () => {
  setHook({
    day: {
      ...monday,
      exercises: [
        exercise({ exerciseId: 'fentes', name: 'Fentes marchées haltères', lastLoad: 12, equipment: 'Haltères', note: 'Par jambe' }),
      ],
    },
  })

  show()

  expect(screen.getByRole('button', { name: 'Charge : 12 kg par haltère' })).toBeInTheDocument()
  expect(screen.getByText(/Dernière fois : 12 kg par haltère/)).toBeInTheDocument()
  expect(screen.getByText('4 séries de 10 répétitions par jambe')).toBeInTheDocument()
})

test('séance complète : carte Séance terminée', async () => {
  const user = userEvent.setup()
  setHook({ sets: [...sets('presse', 4), ...sets('curl', 3), ...sets('planche', 3)] })
  show()

  expect(screen.getByRole('heading', { level: 2, name: 'Séance terminée' })).toBeInTheDocument()
  expect(screen.getByText('10 séries enregistrées')).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: /Valider la série/ })).not.toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Revenir à Aujourd’hui' }))

  expect(onBack).toHaveBeenCalled()
})

test('chargement en échec : message et Réessayer', async () => {
  const user = userEvent.setup()
  setHook({ day: null, error: true })
  show()

  expect(screen.getByRole('alert')).toHaveTextContent('Chargement impossible')
  expect(screen.queryByText(/Pas de séance au programme/)).not.toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Réessayer' }))

  expect(reload).toHaveBeenCalledTimes(1)
})

test('jour sans séance au programme : message et retour', async () => {
  const user = userEvent.setup()
  setHook({ day: null })
  show(new Date('2026-11-20T18:00:00Z'))

  expect(screen.getByText('Pas de séance au programme aujourd’hui.')).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: /Valider la série/ })).not.toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Retour : Aujourd’hui' }))

  expect(onBack).toHaveBeenCalled()
})

test('le retour ramène à Aujourd’hui, la séance continue', async () => {
  const user = userEvent.setup()
  show()

  await user.click(screen.getByRole('button', { name: 'Retour : Aujourd’hui' }))

  expect(onBack).toHaveBeenCalled()
})

test('au premier chargement, la forme du contenu', () => {
  setHook({ loading: true, day: null })
  show()

  expect(screen.getByRole('status')).toHaveTextContent('Chargement de la séance…')
})

// — Corriger, annuler, terminer (tâche 14) —

test('la série validée s’annonce, et Annuler la supprime', async () => {
  const user = userEvent.setup()
  show()

  await user.click(screen.getByRole('button', { name: 'Valider la série 1' }))

  expect(screen.getByRole('status')).toHaveTextContent('Série 1 enregistrée · 40 kg × 10')
  await user.click(screen.getByRole('button', { name: 'Annuler' }))
  expect(deleteLastSet).toHaveBeenCalledWith('presse')
  expect(screen.queryByRole('button', { name: 'Annuler' })).not.toBeInTheDocument()
})

test('toucher une série faite ouvre sa correction', async () => {
  const user = userEvent.setup()
  setHook({ sets: sets('presse', 2) })
  show()

  await user.click(screen.getByRole('button', { name: 'Série 1, faite' }))
  const sheet = screen.getByRole('dialog', { name: 'Série 1' })
  // Une série du milieu ne se supprime pas : son numéro serait réutilisé.
  expect(within(sheet).queryByRole('button', { name: 'Supprimer la série' })).not.toBeInTheDocument()
  await user.click(within(sheet).getByRole('button', { name: 'Augmenter la charge' }))
  await user.click(within(sheet).getByRole('button', { name: 'Enregistrer' }))

  expect(updateSet).toHaveBeenCalledWith(hook.value.sets[0].key, { loadKg: 42.5, reps: 10 })
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
})

test('seule la dernière série propose Supprimer', async () => {
  const user = userEvent.setup()
  setHook({ sets: sets('presse', 2) })
  show()

  await user.click(screen.getByRole('button', { name: 'Série 2, faite' }))
  await user.click(within(screen.getByRole('dialog', { name: 'Série 2' })).getByRole('button', { name: 'Supprimer la série' }))

  expect(deleteLastSet).toHaveBeenCalledWith('presse')
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
})

test('Terminer la séance demande une confirmation puis revient', async () => {
  const user = userEvent.setup()
  setHook({ sets: sets('presse', 1) })
  show()

  await user.click(screen.getByRole('button', { name: 'Terminer la séance' }))
  expect(screen.getByText('Terminer la séance maintenant ? Les séries non faites resteront à faire.')).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Continuer la séance' }))
  expect(endSession).not.toHaveBeenCalled()

  await user.click(screen.getByRole('button', { name: 'Terminer la séance' }))
  await user.click(screen.getByRole('button', { name: 'Terminer' }))

  expect(endSession).toHaveBeenCalled()
  expect(onBack).toHaveBeenCalled()
})

test('sans aucune série, rien à terminer', () => {
  show()
  expect(screen.queryByRole('button', { name: 'Terminer la séance' })).not.toBeInTheDocument()
})

test('un échec de suppression se lit', () => {
  setHook({ sets: sets('presse', 2), deleteError: 'La série n’a pas été supprimée. Vérifiez le réseau, puis réessayez.' })
  show()

  expect(screen.getByRole('alert')).toHaveTextContent('La série n’a pas été supprimée.')
})

test('à minuit, le mode séance suit le nouveau jour', () => {
  const view = show()

  view.rerender(<SessionMode date={tuesdayDate} onBack={onBack} onOpenAssistant={onOpenAssistant} />)

  expect(hook.spy).toHaveBeenLastCalledWith(tuesdayDate)
})

test('chaque exercice à suivre se lit en entier : son nom, puis sa cible', () => {
  render(<SessionMode date={mondayDate} onBack={vi.fn()} onOpenAssistant={vi.fn()} />)

  const next = screen.getByRole('list', { name: 'À suivre' })
  expect(within(next).getByRole('button', { name: 'Leg curl allongé, 3 × 12' })).toBeInTheDocument()
})

test('supprimer une série depuis sa feuille retire le bandeau d’annulation', async () => {
  const user = userEvent.setup()
  setHook({ sets: sets('presse', 1) })
  show()
  await user.click(screen.getByRole('button', { name: 'Valider la série 2' }))
  expect(screen.getByRole('button', { name: 'Annuler' })).toBeInTheDocument()

  await user.click(screen.getByRole('button', { name: 'Série 1, faite' }))
  await user.click(within(screen.getByRole('dialog', { name: 'Série 1' })).getByRole('button', { name: 'Supprimer la série' }))

  // « Annuler » visait la série tout juste validée : après une autre suppression, il viserait la mauvaise.
  expect(screen.queryByRole('button', { name: 'Annuler' })).not.toBeInTheDocument()
  expect(deleteLastSet).toHaveBeenCalledTimes(1)
})

// — Écran caché, app relancée (relecture du 05/12) —

test('caché par le geste retour, le mode séance ferme sa feuille et sa confirmation, et garde l’exercice choisi', async () => {
  const user = userEvent.setup()
  setHook({ sets: [...sets('presse', 1), ...sets('curl', 1)] })
  const page = (visible: boolean) => (
    <SessionMode date={mondayDate} visible={visible} onBack={onBack} onOpenAssistant={onOpenAssistant} />
  )
  const view = render(page(true))
  await user.click(within(screen.getByRole('list', { name: 'À suivre' })).getByRole('button', { name: /Leg curl allongé/ }))
  await user.click(screen.getByRole('button', { name: 'Terminer la séance' }))
  await user.click(screen.getByRole('button', { name: 'Série 1, faite' }))
  expect(document.body.style.overflow).toBe('hidden')

  // Caché, pas démonté : sa feuille ne fige plus la page affichée à sa place.
  view.rerender(page(false))
  expect(screen.queryByRole('dialog', { hidden: true })).not.toBeInTheDocument()
  expect(document.body.style.overflow).toBe('')

  view.rerender(page(true))
  expect(screen.getByRole('heading', { level: 2, name: 'Leg curl allongé' })).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Terminer la séance' })).toBeInTheDocument()
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
})

const CHOSEN = 'suivi-sport:exercice-choisi:2026-11-16'
const chooseInList = (user: ReturnType<typeof userEvent.setup>, name: RegExp) =>
  user.click(within(screen.getByRole('list', { name: 'À suivre' })).getByRole('button', { name }))

test('relancée par iOS, l’app reprend sur l’exercice choisi dans « À suivre », pas sur le premier à faire', async () => {
  const user = userEvent.setup()
  // Machine prise : Leg curl choisi, deux séries sur trois ; la presse n'en a qu'une sur quatre.
  setHook({ sets: [...sets('presse', 1), ...sets('curl', 2)] })
  const first = show()
  await chooseInList(user, /Leg curl allongé/)
  first.unmount()

  show()

  expect(screen.getByRole('heading', { level: 2, name: 'Leg curl allongé' })).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Valider la série 3' })).toBeInTheDocument()
})

test('l’exercice choisi s’oublie avec sa dernière série prévue', async () => {
  const user = userEvent.setup()
  setHook({ sets: sets('curl', 2) })
  show()
  await chooseInList(user, /Leg curl allongé/)
  expect(localStorage.getItem(CHOSEN)).toBe('curl')

  await user.click(screen.getByRole('button', { name: 'Valider la série 3' }))

  expect(localStorage.getItem(CHOSEN)).toBeNull()
})

test('un exercice gardé qui n’est pas au programme du jour est ignoré', () => {
  localStorage.setItem(CHOSEN, 'tirage-poulie')

  show()

  expect(screen.getByRole('heading', { level: 2, name: 'Presse à cuisses' })).toBeInTheDocument()
})

test('le choix d’un jour précédent ne compte pas et ne s’accumule pas sur l’appareil', async () => {
  const user = userEvent.setup()
  localStorage.setItem('suivi-sport:exercice-choisi:2026-11-13', 'curl')
  show()
  expect(screen.getByRole('heading', { level: 2, name: 'Presse à cuisses' })).toBeInTheDocument()

  await chooseInList(user, /Gainage planche/)

  expect(Object.keys(localStorage).filter((key) => key.startsWith('suivi-sport:exercice-choisi:'))).toEqual([CHOSEN])
  expect(localStorage.getItem(CHOSEN)).toBe('planche')
})

test('sans stockage sur l’appareil (navigation privée), choisir un exercice marche quand même', async () => {
  const user = userEvent.setup()
  const unavailable = () => {
    throw new DOMException('Stockage indisponible', 'SecurityError')
  }
  vi.spyOn(Storage.prototype, 'getItem').mockImplementation(unavailable)
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(unavailable)
  vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(unavailable)
  show()

  await chooseInList(user, /Gainage planche/)

  expect(screen.getByRole('heading', { level: 2, name: 'Gainage planche' })).toBeInTheDocument()
})

const goblet = (overrides: Partial<ProgramExercise> = {}) =>
  exercise({ exerciseId: 'goblet', name: 'Goblet squat', equipment: 'Haltère', targetRepsMin: 8, targetReps: 12, lastLoad: 12, ...overrides })
const homeDay = (exercises: ProgramExercise[], dumbbellLoads = [2, 4, 6, 8, 10, 12, 14]): ProgramDay => ({
  ...monday,
  exercises,
  dumbbellLoads,
})

test('un seul haltère : + et − passent d’une charge possible à l’autre', async () => {
  const user = userEvent.setup()
  setHook({ day: homeDay([goblet()]) })
  show()

  expect(screen.getByRole('button', { name: 'Charge : 12 kg' })).toBeInTheDocument()
  expect(screen.getByText('charges de l’haltère')).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Augmenter la charge' }))
  expect(screen.getByRole('button', { name: 'Charge : 14 kg' })).toBeInTheDocument()
  // Plus rien au-dessus de 14 kg : la charge ne bouge plus.
  await user.click(screen.getByRole('button', { name: 'Augmenter la charge' }))
  expect(screen.getByRole('button', { name: 'Charge : 14 kg' })).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Diminuer la charge' }))
  await user.click(screen.getByRole('button', { name: 'Valider la série 1' }))

  expect(logSet).toHaveBeenCalledWith({ exerciseId: 'goblet', loadKg: 12, reps: 12 })
})

test('un seul haltère sans charges connues : le pas par défaut', async () => {
  const user = userEvent.setup()
  setHook({ day: homeDay([goblet()], []) })
  show()

  await user.click(screen.getByRole('button', { name: 'Augmenter la charge' }))

  expect(screen.getByRole('button', { name: 'Charge : 14,5 kg' })).toBeInTheDocument()
  expect(screen.getByText('par pas de 2,5 kg')).toBeInTheDocument()
})

test('haltère au maximum : la consigne remplace la charge suivante', () => {
  setHook({ day: homeDay([goblet({ lastLoad: 14, progressionCue: 'dumbbell-max' })]) })
  show()

  expect(screen.getByText(/Dernière fois : 14 kg/)).toBeInTheDocument()
  expect(
    screen.getByText('Haltère au maximum : descente en 4 secondes et pause de 2 secondes au point le plus dur.'),
  ).toBeInTheDocument()
})

test('poids du corps en haut de la fourchette : la consigne de la variante plus dure', () => {
  setHook({
    day: homeDay([
      exercise({ exerciseId: 'pompes', name: 'Pompes', tracksLoad: false, equipment: 'Poids du corps', progressionCue: 'bodyweight-top' }),
    ]),
  })
  show()

  expect(
    screen.getByText('Haut de la fourchette atteint la dernière fois : passez à la variante « Plus dur » de la fiche.'),
  ).toBeInTheDocument()
})

test.each([null, undefined])('sans consigne (%s), aucune ligne de consigne', (progressionCue) => {
  setHook({ day: homeDay([goblet({ progressionCue })]) })
  show()

  expect(screen.queryByText(/Haltère au maximum/)).not.toBeInTheDocument()
  expect(screen.queryByText(/variante plus dure/)).not.toBeInTheDocument()
})

test('la correction d’une série suit aussi les charges de l’haltère', async () => {
  const user = userEvent.setup()
  setHook({ day: homeDay([goblet()]), sets: sets('goblet', 1).map((set) => ({ ...set, loadKg: 12 })) })
  show()

  await user.click(screen.getByRole('button', { name: 'Série 1, faite' }))
  const sheet = screen.getByRole('dialog', { name: 'Série 1' })
  expect(within(sheet).getByText('charges de l’haltère')).toBeInTheDocument()
  await user.click(within(sheet).getByRole('button', { name: 'Augmenter la charge' }))
  await user.click(within(sheet).getByRole('button', { name: 'Augmenter la charge' }))
  await user.click(within(sheet).getByRole('button', { name: 'Enregistrer' }))

  expect(updateSet).toHaveBeenCalledWith(hook.value.sets[0].key, { loadKg: 14, reps: 10 })
})

test('l’exercice en cours qui a une fiche propose « Voir le mouvement »', async () => {
  const user = userEvent.setup()
  setHook({ day: homeDay([goblet({ slug: 'goblet-squat' })]) })
  show()

  await user.click(screen.getByRole('button', { name: 'Voir le mouvement' }))

  const sheet = screen.getByRole('dialog', { name: 'Goblet squat' })
  expect(within(sheet).getByAltText('Goblet squat, début du mouvement')).toBeInTheDocument()
  await user.click(within(sheet).getByRole('button', { name: 'Fermer' }))
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
})

test.each([undefined, 'inconnu'])('sans fiche (slug %s), pas de « Voir le mouvement »', (slug) => {
  setHook({ day: homeDay([goblet({ slug })]) })
  show()

  expect(screen.queryByRole('button', { name: 'Voir le mouvement' })).not.toBeInTheDocument()
})

const warmup = {
  minutes: 5,
  steps: [
    { label: 'Jumping jacks', dose: '1 min', guide: null },
    { label: 'Cercles de hanches', dose: '10 par sens', guide: 'cercles-hanches' },
  ],
}
const cooldown = { minutes: 4, steps: [{ label: 'Étirement du mollet', dose: '30 s par jambe', guide: 'etirement-mollet' }] }
const withRoutines = (exercises: ProgramExercise[] = [goblet()]): ProgramDay => ({ ...homeDay(exercises), warmup, cooldown })

test('avant la première série, la carte Échauffement est au-dessus de l’exercice en cours', () => {
  setHook({ day: withRoutines() })
  show()

  const card = screen.getByRole('region', { name: 'Échauffement · 5 min' })
  const exerciseCard = screen.getByRole('region', { name: 'Goblet squat' })
  expect(card.compareDocumentPosition(exerciseCard) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  expect(within(card).getByRole('checkbox', { name: 'Jumping jacks, 1 min' })).not.toBeChecked()
})

test('une étape cochée le reste après une relance le même jour', async () => {
  const user = userEvent.setup()
  setHook({ day: withRoutines() })
  const view = show()

  await user.click(screen.getByRole('checkbox', { name: 'Jumping jacks, 1 min' }))
  view.unmount()
  show()

  expect(screen.getByRole('checkbox', { name: 'Jumping jacks, 1 min' })).toBeChecked()
})

test('« Échauffement terminé » replie la carte en une ligne qui se rouvre', async () => {
  const user = userEvent.setup()
  setHook({ day: withRoutines() })
  show()

  await user.click(screen.getByRole('button', { name: 'Échauffement terminé' }))

  expect(screen.queryByRole('region', { name: 'Échauffement · 5 min' })).not.toBeInTheDocument()
  expect(screen.getByText('Échauffement fait')).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Revoir l’échauffement' }))
  expect(screen.getByRole('region', { name: 'Échauffement · 5 min' })).toBeInTheDocument()
})

test('replier ou rouvrir l’échauffement garde le focus près de la carte, pour VoiceOver', async () => {
  const user = userEvent.setup()
  setHook({ day: withRoutines() })
  show()

  await user.click(screen.getByRole('button', { name: 'Échauffement terminé' }))
  expect(screen.getByRole('button', { name: 'Revoir l’échauffement' })).toHaveFocus()

  await user.click(screen.getByRole('button', { name: 'Revoir l’échauffement' }))
  expect(screen.getByRole('checkbox', { name: 'Jumping jacks, 1 min' })).toHaveFocus()
})

test('dès la première série, l’échauffement est replié sans rien toucher', () => {
  setHook({ day: withRoutines(), sets: sets('goblet', 1) })
  show()

  expect(screen.queryByRole('region', { name: 'Échauffement · 5 min' })).not.toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Revoir l’échauffement' })).toBeInTheDocument()
})

test.each([undefined, null])('un jour sans échauffement (%s) n’affiche ni carte ni ligne', (routine) => {
  setHook({ day: { ...homeDay([goblet()]), warmup: routine, cooldown: routine } })
  show()

  expect(screen.queryByText(/Échauffement/)).not.toBeInTheDocument()
})

test('« Voir » dans l’échauffement ouvre la fiche de l’étape', async () => {
  const user = userEvent.setup()
  setHook({ day: withRoutines() })
  show()

  await user.click(screen.getByRole('button', { name: 'Voir le mouvement : Cercles de hanches' }))

  expect(screen.getByRole('dialog', { name: 'Cercles de hanches' })).toBeInTheDocument()
})

test('séance terminée : le retour au calme à cocher, au-dessus de « Revenir à Aujourd’hui »', async () => {
  const user = userEvent.setup()
  setHook({ day: withRoutines(), sets: sets('goblet', 4) })
  show()

  const section = screen.getByRole('region', { name: 'Retour au calme · 4 min' })
  const back = screen.getByRole('button', { name: 'Revenir à Aujourd’hui' })
  expect(section.compareDocumentPosition(back) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  await user.click(within(section).getByRole('checkbox', { name: 'Étirement du mollet, 30 s par jambe' }))
  expect(within(section).getByRole('checkbox', { name: 'Étirement du mollet, 30 s par jambe' })).toBeChecked()
  // L'échauffement ne revient pas sur la carte de fin.
  expect(screen.queryByText(/Échauffement/)).not.toBeInTheDocument()
})

test('séance terminée sans retour au calme : la carte de fin comme avant', () => {
  setHook({ day: homeDay([goblet()]), sets: sets('goblet', 4) })
  show()

  expect(screen.getByRole('heading', { name: 'Séance terminée' })).toBeInTheDocument()
  expect(screen.queryByText(/Retour au calme/)).not.toBeInTheDocument()
})
