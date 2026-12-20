import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { ExplainContext } from '../../../src/features/explain/explainContext'
import { TodayView } from '../../../src/features/today/TodayView'
import type { TodayModel } from '../../../src/features/today/useTodayModel'

const days = ['M', 'M', 'J', 'V', 'S', 'D', 'L']
const STEPS = [7820, 9150, 6400, 10200, 5100, 8400, 5250]

// Lundi 30 novembre, jour d'entraînement (maquette 4:2).
const monday: TodayModel = {
  dateLabel: 'Lundi 30 novembre',
  chips: { seance: 'À faire', proteines: '64 g', sommeil: '6 h 40', recuperation: 'Bonne', pas: '5 250' },
  headline: {
    title: 'Prochaine séance : bas du corps A',
    subtitle: '5 exercices. Presse à cuisses : 82,5 kg proposés, vous avez validé vos 4 séries la dernière fois.',
  },
  status: 'a-faire',
  session: {
    card: 'seance',
    name: 'Bas du corps A',
    action: { label: 'Commencer la séance', kind: 'principal' },
    week: [
      { weekday: 1, letter: 'L', state: 'aujourdhui' },
      { weekday: 2, letter: 'M', state: 'libre' },
      { weekday: 3, letter: 'M', state: 'libre' },
      { weekday: 4, letter: 'J', state: 'libre' },
      { weekday: 5, letter: 'V', state: 'libre' },
      { weekday: 6, letter: 'S', state: 'libre' },
      { weekday: 7, letter: 'D', state: 'libre' },
    ],
    doneCount: 0,
    plannedCount: 4,
    exercises: [
      { name: 'Presse à cuisses', target: '4 × 10', load: '82,5 kg', note: '+2,5 kg' },
      { name: 'Gainage planche', target: '3 × 40 s', load: 'poids du corps', note: '' },
    ],
    next: 'Prochaine séance : bas du corps A.',
    choices: [],
  },
  protein: {
    total: 64,
    target: 120,
    floor: 100,
    quickMeals: [
      { label: 'Shaker', grams: 25 },
      { label: 'Skyr', grams: 15 },
    ],
    remaining: 'Encore 56 g pour la cible.',
    saveFailed: false,
    loaded: true,
  },
  sleep: {
    title: 'Cette nuit',
    hours: 6 + 40 / 60,
    stages: [
      { key: 'eveil', label: 'Éveil', minutes: 12, display: '12 min' },
      { key: 'paradoxal', label: 'Paradoxal', minutes: 82, display: '1 h 22' },
      { key: 'leger', label: 'Léger', minutes: 242, display: '4 h 02' },
      { key: 'profond', label: 'Profond', minutes: 64, display: '1 h 04' },
    ],
    comparison: '35 min de moins que votre moyenne de la semaine (7 h 15).',
  },
  recovery: {
    state: 'bonne',
    lastNightH: 6 + 40 / 60,
    restingHr: { recent: 56, usual: 57 },
    hrv: { recent: 44, usual: 46 },
    reasons: [],
    sentence: 'Fréquence au repos 56 bpm et variabilité 44 ms, dans vos habitudes.',
  },
  steps: {
    value: 5250,
    when: 'aujourd’hui',
    asOf: '8 h 12',
    bars: STEPS.map((value, index) => ({
      key: String(index),
      label: days[index],
      value,
      muted: index === 6,
      display: `${value} pas`,
    })),
    average: 7845,
  },
  startSteps: null,
  nextSessionHint: null,
  weighInDue: false,
  weighInKind: 'pesee',
  reviewCard: null,
  syncLine: 'Montre synchronisée aujourd’hui à 08:12',
  incomplete: false,
  pendingSets: 0,
}

// Dimanche 29 novembre, premier lancement (maquette 12:465).
const firstLaunch: TodayModel = {
  ...monday,
  dateLabel: 'Dimanche 29 novembre',
  status: 'premiere',
  chips: { ...monday.chips, proteines: '0 g' },
  headline: {
    title: 'Première séance : bas du corps A',
    subtitle: '5 exercices. La première fois, prenez des charges confortables : l’app proposera ensuite la progression.',
  },
  session: { ...monday.session!, plannedCount: 2 },
  protein: { ...monday.protein, total: 0, quickMeals: [], remaining: 'Encore 120 g pour la cible.' },
  startSteps: [
    { id: 'repas', done: false },
    { id: 'pesee', done: false },
    { id: 'seance', done: false },
  ],
  nextSessionHint: 'Bas du corps A, 5 exercices',
}

// Jeudi 3 décembre, semaine 1 : deux séances faites sur deux, l'objectif est atteint.
const goalReached: TodayModel = {
  ...monday,
  dateLabel: 'Jeudi 3 décembre',
  status: 'repos',
  chips: { ...monday.chips, seance: 'Repos' },
  headline: { title: 'Objectif de la semaine atteint', subtitle: 'Prochaine séance : bas du corps B.' },
  session: {
    card: 'semaine',
    name: 'Bas du corps B',
    action: { label: 'Faire une séance en plus', kind: 'secondaire' },
    week: [
      { weekday: 1, letter: 'L', state: 'faite' },
      { weekday: 2, letter: 'M', state: 'libre' },
      { weekday: 3, letter: 'M', state: 'faite' },
      { weekday: 4, letter: 'J', state: 'aujourdhui' },
      { weekday: 5, letter: 'V', state: 'libre' },
      { weekday: 6, letter: 'S', state: 'libre' },
      { weekday: 7, letter: 'D', state: 'libre' },
    ],
    doneCount: 2,
    plannedCount: 2,
    exercises: [],
    next: 'Prochaine séance : bas du corps B.',
    choices: [],
  },
}

// Montre muette : ni nuit, ni pas, ni habitude.
const noWatch: TodayModel = {
  ...monday,
  chips: { ...monday.chips, sommeil: '—', recuperation: '—', pas: '—' },
  sleep: { title: 'Cette nuit', hours: null, stages: null, comparison: null },
  recovery: {
    state: 'inconnue',
    lastNightH: null,
    restingHr: { recent: null, usual: null },
    hrv: { recent: null, usual: null },
    reasons: [],
    sentence: 'Pas assez de données.',
  },
  steps: {
    value: null,
    when: 'aujourd’hui',
    asOf: null,
    bars: days.map((label, index) => ({ key: String(index), label, value: null, display: 'pas de mesure' })),
    average: null,
  },
  syncLine: 'Montre pas encore synchronisée',
}

const actions = {
  startSession: vi.fn(),
  chooseSession: vi.fn(),
  addMeal: vi.fn(),
  openProtein: vi.fn(),
  openQuickMeals: vi.fn(),
  openMealPhoto: vi.fn(),
  openDetail: vi.fn(),
  openBilan: vi.fn(),
  newMeasurement: vi.fn(),
  openAssistant: vi.fn(),
  openProfile: vi.fn(),
  retry: vi.fn(),
  retryPending: vi.fn(),
}

const scrollIntoView = vi.fn()

beforeEach(() => {
  Object.values(actions).forEach((fn) => fn.mockReset())
  scrollIntoView.mockReset()
  Element.prototype.scrollIntoView = scrollIntoView
})

afterEach(() => {
  delete (Element.prototype as Partial<Element>).scrollIntoView
})

const cardTitles = () => screen.getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent)

test('les pastilles se lisent libellé et valeur, et mènent à leur carte', async () => {
  const user = userEvent.setup()
  render(<TodayView model={monday} actions={actions} />)

  expect(screen.getByRole('button', { name: 'Protéines : 64 g' })).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Récupération : Bonne' })).toBeInTheDocument()

  await user.click(screen.getByRole('button', { name: 'Protéines : 64 g' }))
  expect(scrollIntoView).toHaveBeenCalledTimes(1)
  expect(scrollIntoView.mock.contexts[0]).toBe(screen.getByRole('region', { name: 'Protéines' }))
})

test('le titre-phrase et la carte de séance', async () => {
  const user = userEvent.setup()
  render(<TodayView model={monday} actions={actions} />)

  expect(screen.getByRole('heading', { level: 1, name: /Prochaine séance : bas du corps A/ })).toBeInTheDocument()
  expect(screen.getByText('Lundi 30 novembre')).toBeInTheDocument()
  const session = screen.getByRole('region', { name: 'Séance' })
  expect(within(session).getByText('Presse à cuisses')).toBeInTheDocument()
  expect(within(session).getByText('82,5 kg')).toBeInTheDocument()
  expect(within(session).getByText('+2,5 kg')).toBeInTheDocument()
  expect(within(session).getByText('0 sur 4')).toBeInTheDocument()
  expect(within(session).getByLabelText('Lundi, aujourd’hui')).toBeInTheDocument()
  expect(within(session).getByLabelText('Samedi, pas de séance')).toBeInTheDocument()

  await user.click(screen.getByRole('button', { name: 'Commencer la séance' }))
  expect(actions.startSession).toHaveBeenCalled()
})

test('jour d’entraînement : la séance d’abord', () => {
  render(<TodayView model={monday} actions={actions} />)
  expect(cardTitles()).toEqual(['Séance', 'Protéines', 'Sommeil', 'Récupération', 'Pas'])
})

test('un repas récurrent s’ajoute d’un geste', async () => {
  const user = userEvent.setup()
  render(<TodayView model={monday} actions={actions} />)

  await user.click(screen.getByRole('button', { name: 'Shaker, 25 g' }))
  expect(actions.addMeal).toHaveBeenCalledWith({ label: 'Shaker', grams: 25 })

  await user.click(screen.getByRole('button', { name: 'Autre repas' }))
  expect(actions.openProtein).toHaveBeenCalled()
  expect(screen.getByText('Encore 56 g pour la cible.', { exact: false })).toBeInTheDocument()
})

test('la carte Protéines ouvre la photo d’un repas', async () => {
  const user = userEvent.setup()
  render(<TodayView model={monday} actions={actions} />)

  await user.click(screen.getByRole('button', { name: 'Photo d’un repas' }))

  expect(actions.openMealPhoto).toHaveBeenCalled()
})

test('sans repas récurrent, la carte invite à en créer', async () => {
  const user = userEvent.setup()
  render(<TodayView model={{ ...monday, protein: { ...monday.protein, quickMeals: [] } }} actions={actions} />)

  expect(screen.getByText('Créez vos repas récurrents pour ajouter vos protéines d’un geste')).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Créer mes repas récurrents' }))
  expect(actions.openQuickMeals).toHaveBeenCalled()
})

test('tant que la journée n’est pas lue, la carte Protéines grise ses repas récurrents et sa photo', async () => {
  const user = userEvent.setup()
  const unread = { ...monday.protein, loaded: false }
  const { rerender } = render(<TodayView model={{ ...monday, protein: unread }} actions={actions} />)

  expect(screen.getByRole('button', { name: 'Shaker, 25 g' })).toBeDisabled()
  expect(screen.getByRole('button', { name: 'Photo d’un repas' })).toBeDisabled()
  await user.click(screen.getByRole('button', { name: 'Shaker, 25 g' }))
  expect(actions.addMeal).not.toHaveBeenCalled()
  // Le détail reste ouvert à tous : il montre la lecture en cours, ou de quoi réessayer.
  expect(screen.getByRole('button', { name: 'Autre repas' })).toBeEnabled()

  rerender(<TodayView model={{ ...monday, protein: { ...unread, quickMeals: [] } }} actions={actions} />)
  expect(screen.getByRole('button', { name: 'Créer mes repas récurrents' })).toBeDisabled()
  expect(screen.getByRole('button', { name: 'Photo d’un repas' })).toBeDisabled()
})

test('pour bien démarrer : 0 sur 3, absent une fois tout fait', async () => {
  const user = userEvent.setup()
  const { rerender } = render(<TodayView model={firstLaunch} actions={actions} />)

  expect(screen.getByText('Pour bien démarrer')).toBeInTheDocument()
  expect(screen.getByText('0 sur 3')).toBeInTheDocument()
  expect(screen.getByText('Bas du corps A, 5 exercices')).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: /Faire votre première pesée/ }))
  expect(actions.newMeasurement).toHaveBeenCalled()

  rerender(<TodayView model={{ ...firstLaunch, startSteps: null }} actions={actions} />)
  expect(screen.queryByText('Pour bien démarrer')).not.toBeInTheDocument()
})

test('l’objectif atteint : la carte Semaine propose une séance en plus', async () => {
  const user = userEvent.setup()
  render(<TodayView model={goalReached} actions={actions} />)

  expect(cardTitles()).toEqual(['Protéines', 'Sommeil', 'Récupération', 'Semaine', 'Pas'])
  expect(screen.getByText('2 sur 2')).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Faire une séance en plus' }))
  expect(actions.startSession).toHaveBeenCalled()
})

test('la bande de la semaine : 7 jours, les séances cochées, aucun jour manqué', () => {
  render(<TodayView model={goalReached} actions={actions} />)

  expect(screen.getByLabelText('Lundi, faite')).toBeInTheDocument()
  expect(screen.getByLabelText('Mercredi, faite')).toBeInTheDocument()
  expect(screen.getByLabelText('Jeudi, aujourd’hui')).toBeInTheDocument()
  expect(screen.getByLabelText('Dimanche, pas de séance')).toBeInTheDocument()
  expect(screen.queryByLabelText(/manquée/)).not.toBeInTheDocument()
})

test('pesée due et bilan à ouvrir', async () => {
  const user = userEvent.setup()
  render(<TodayView model={{ ...monday, weighInDue: true, reviewCard: { kind: 'a-ouvrir' } }} actions={actions} />)

  expect(screen.getByText('Votre bilan de la semaine vous attend')).toBeInTheDocument()
  // Pesée et bilan viennent juste après la première carte.
  expect(cardTitles().slice(0, 3)).toEqual(['Séance', 'Pesée de la semaine', 'Bilan de la semaine'])

  await user.click(screen.getByRole('button', { name: 'Nouvelle mesure' }))
  expect(actions.newMeasurement).toHaveBeenCalled()
  await user.click(screen.getByRole('button', { name: 'Ouvrir le bilan' }))
  expect(actions.openBilan).toHaveBeenCalled()
})

test('la balance envoie le poids : la carte rappelle le tour de taille, à la même place', async () => {
  const user = userEvent.setup()
  render(<TodayView model={{ ...monday, weighInDue: true, weighInKind: 'tour-de-taille' }} actions={actions} />)

  expect(cardTitles().slice(0, 2)).toEqual(['Séance', 'Tour de taille de la semaine'])
  expect(
    screen.getByText('Le poids arrive d’Apple Santé ; reste le tour de taille, une fois par semaine.'),
  ).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Nouvelle mesure' }))
  expect(actions.newMeasurement).toHaveBeenCalled()
})

test('l’étape de la première pesée dit d’où vient le poids', () => {
  render(<TodayView model={firstLaunch} actions={actions} />)

  expect(
    screen.getByText('Le poids par la balance ou à la main, le tour de taille chaque semaine'),
  ).toBeInTheDocument()
})

test('des propositions à décider', () => {
  render(<TodayView model={{ ...monday, reviewCard: { kind: 'a-decider', count: 2 } }} actions={actions} />)
  expect(screen.getByText('2 propositions à décider')).toBeInTheDocument()
})

test('montre muette : états vides, aucun nombre inventé', () => {
  render(<TodayView model={noWatch} actions={actions} />)

  expect(screen.getByText('Pas de nuit reçue de la montre')).toBeInTheDocument()
  expect(screen.getByText('Aucun pas reçu de la montre depuis hier')).toBeInTheDocument()
  expect(screen.getByText('Pas assez de données.')).toBeInTheDocument()
  expect(document.body.textContent).not.toMatch(/NaN|Infinity|0 h 00|undefined/)
})

test('la nuit, la récupération et les pas', () => {
  render(<TodayView model={monday} actions={actions} />)

  const sleep = screen.getByRole('region', { name: 'Sommeil' })
  expect(within(sleep).getByText('6 h 40')).toBeInTheDocument()
  expect(within(sleep).getByRole('img', { name: 'Phases de la nuit : 6 h 40' })).toBeInTheDocument()
  const recovery = screen.getByRole('region', { name: 'Récupération' })
  expect(within(recovery).getByText('Bonne')).toBeInTheDocument()
  expect(within(recovery).getByText('habitude 57')).toBeInTheDocument()
  const steps = screen.getByRole('region', { name: 'Pas' })
  expect(within(steps).getByText('moyenne 7 845 · objectif 8 000')).toBeInTheDocument()
  // La journée en cours, avec l'heure de l'envoi qui a apporté ses pas.
  expect(within(steps).getByText('pas aujourd’hui, à 8 h 12')).toBeInTheDocument()
})

test('les détails, l’assistant et le profil', async () => {
  const user = userEvent.setup()
  render(<TodayView model={monday} actions={actions} />)

  await user.click(screen.getByRole('button', { name: 'Voir le détail : Sommeil' }))
  expect(actions.openDetail).toHaveBeenCalledWith('sommeil')
  await user.click(screen.getByRole('button', { name: 'Voir le détail : Pas' }))
  expect(actions.openDetail).toHaveBeenCalledWith('activite')
  await user.click(screen.getByRole('button', { name: 'Assistant' }))
  expect(actions.openAssistant).toHaveBeenCalled()
  await user.click(screen.getByRole('button', { name: 'Profil' }))
  expect(actions.openProfile).toHaveBeenCalled()
})

test('une source illisible : on le dit, et on propose de réessayer', async () => {
  const user = userEvent.setup()
  render(<TodayView model={{ ...monday, incomplete: true }} actions={actions} />)

  expect(screen.getByRole('alert')).toHaveTextContent('Une partie des données n’a pas pu être lue.')
  await user.click(screen.getByRole('button', { name: 'Réessayer' }))
  expect(actions.retry).toHaveBeenCalled()
})

test('des séries en attente : on le dit, et Renvoyer les renvoie', async () => {
  const user = userEvent.setup()
  render(<TodayView model={{ ...monday, pendingSets: 2 }} actions={actions} />)

  expect(screen.getByText('2 séries en attente d’envoi')).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Renvoyer' }))
  expect(actions.retryPending).toHaveBeenCalled()
})

test('sans série en attente, rien ne s’affiche', () => {
  render(<TodayView model={monday} actions={actions} />)

  expect(screen.queryByText(/en attente d’envoi/)).not.toBeInTheDocument()
})

test('la montre en retard : les pas d’hier et la nuit d’avant, nommés', () => {
  render(
    <TodayView
      model={{
        ...monday,
        chips: { ...monday.chips, pas: '8 400' },
        steps: { ...monday.steps, value: 8400, when: 'hier', asOf: null },
        sleep: { ...monday.sleep, title: 'Nuit du 27 au 28 novembre' },
      }}
      actions={actions}
    />,
  )

  const steps = screen.getByRole('region', { name: 'Pas' })
  expect(within(steps).getByText('8 400')).toBeInTheDocument()
  expect(within(steps).getByText('pas hier')).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Pas hier : 8 400' })).toBeInTheDocument()
  expect(within(screen.getByRole('region', { name: 'Sommeil' })).getByText('Nuit du 27 au 28 novembre')).toBeInTheDocument()
})

test('hier pas encore fini en base : ses pas disent l’heure de leur dernier envoi', () => {
  render(
    <TodayView
      model={{
        ...monday,
        chips: { ...monday.chips, pas: '8 400' },
        steps: { ...monday.steps, value: 8400, when: 'hier', asOf: '22 h 10' },
      }}
      actions={actions}
    />,
  )

  const legend = within(screen.getByRole('region', { name: 'Pas' })).getByText('pas hier, à 22 h 10')
  // Espaces insécables : « à 22 h 10 » ne se coupe pas en fin de ligne.
  expect(legend.textContent).toBe('pas hier, à 22 h 10')
  // La pastille ne change pas.
  expect(screen.getByRole('button', { name: 'Pas hier : 8 400' })).toBeInTheDocument()
})

test('un enregistrement de protéines raté se lit sur la carte', () => {
  render(<TodayView model={{ ...monday, protein: { ...monday.protein, saveFailed: true } }} actions={actions} />)

  expect(within(screen.getByRole('region', { name: 'Protéines' })).getByRole('alert')).toHaveTextContent(
    'Le dernier changement n’a pas été enregistré.',
  )
})

test('premier lancement : l’étape de la séance lance la première séance, n’importe quel jour', async () => {
  const user = userEvent.setup()
  render(<TodayView model={firstLaunch} actions={actions} />)

  await user.click(screen.getByRole('button', { name: /Faire votre première séance/ }))

  expect(actions.openDetail).not.toHaveBeenCalled()
  expect(actions.startSession).toHaveBeenCalled()
})

// Explication de chaque chiffre (item 8, 11/12/2026) : dans l'app, un « i » suit le titre de chaque
// chiffre d'Aujourd'hui. Le coach reçoit déjà ces données : aucun chiffre n'est transmis, la question
// suffit.
test('dans l’app, un bouton d’information suit chaque chiffre, hors des titres et sans chiffre transmis', async () => {
  const user = userEvent.setup()
  const explain = vi.fn()
  render(
    <ExplainContext.Provider value={explain}>
      <TodayView model={monday} actions={actions} />
    </ExplainContext.Provider>,
  )

  const buttons = screen.getAllByRole('button', { name: /^Comprendre : / })
  expect(buttons.map((button) => button.getAttribute('aria-label'))).toEqual([
    'Comprendre : Séances de la semaine',
    'Comprendre : Protéines du jour',
    'Comprendre : Sommeil',
    'Comprendre : Récupération',
    'Comprendre : Fréquence au repos',
    'Comprendre : Variabilité cardiaque',
    'Comprendre : Pas',
  ])
  // Pas de « i » des charges sur la carte Séance : le détail Entraînement l'a.
  expect(screen.queryByRole('button', { name: 'Comprendre : Charges' })).not.toBeInTheDocument()
  expect(cardTitles()).toEqual(['Séance', 'Protéines', 'Sommeil', 'Récupération', 'Pas'])
  expect(within(screen.getByRole('group', { name: 'Fréquence au repos' })).getByRole('button')).toBe(buttons[4])

  for (const button of buttons) await user.click(button)
  expect(explain.mock.calls.map(([request]) => request)).toEqual([
    { topic: 'seances-semaine', shown: null },
    { topic: 'proteines-jour', shown: null },
    { topic: 'sommeil', shown: null },
    { topic: 'recuperation', shown: null },
    { topic: 'frequence-repos', shown: null },
    { topic: 'variabilite', shown: null },
    { topic: 'pas', shown: null },
  ])
})

test('la carte Semaine garde le « i » des séances, et la montre muette garde les siens', () => {
  const { sleep, recovery, steps } = noWatch
  render(
    <ExplainContext.Provider value={vi.fn()}>
      <TodayView model={{ ...goalReached, sleep, recovery, steps }} actions={actions} />
    </ExplainContext.Provider>,
  )

  expect(within(screen.getByRole('region', { name: 'Semaine' })).getByRole('button', { name: 'Comprendre : Séances de la semaine' })).toBeInTheDocument()
  expect(screen.getByText('2 sur 2')).toBeInTheDocument()
  for (const label of ['Sommeil', 'Récupération', 'Fréquence au repos', 'Variabilité cardiaque', 'Pas']) {
    expect(screen.getByRole('button', { name: `Comprendre : ${label}` })).toBeInTheDocument()
  }
})

test('hors de l’app (sans fournisseur), aucun bouton d’information', () => {
  render(<TodayView model={monday} actions={actions} />)

  expect(screen.queryAllByRole('button', { name: /^Comprendre/ })).toEqual([])
})

test('Changer de séance : toucher une autre séance la choisit', async () => {
  const chooseSession = vi.fn()
  const model = { ...monday, session: { ...monday.session!, choices: [{ id: 'h2', name: 'Haut du corps B' }] } }
  render(<TodayView model={model} actions={{ ...actions, chooseSession }} />)
  await userEvent.click(screen.getByRole('button', { name: 'Haut du corps B' }))
  expect(chooseSession).toHaveBeenCalledWith('h2')
})
