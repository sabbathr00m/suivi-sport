import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

const api = vi.hoisted(() => ({
  fetchMeasurements: vi.fn(),
  fetchWeighIns: vi.fn(),
  saveWeighIn: vi.fn(),
  saveTapeMeasurement: vi.fn(),
}))

vi.mock('../../../src/features/measurements/measurementsApi', () => api)

import { BodyDetail } from '../../../src/features/measurements/BodyDetail'
import { ExplainContext } from '../../../src/features/explain/explainContext'
import { weighInOf, type WeighInSource } from '../../../src/lib/domain/weight'

// Lundi 30 novembre 2026, 8 h à Paris.
const date = new Date('2026-11-30T07:00:00Z')

const measure = (measuredOn: string, weightKg: number, waistCm: number, extra: Record<string, number> = {}) => ({
  measuredOn,
  weightKg,
  waistCm,
  armCm: null,
  thighCm: null,
  chestCm: null,
  ...extra,
})

// Pesées du lundi depuis septembre : 0,4 kg de moins par semaine en novembre (maquette 14:615).
const MEASURES = [
  measure('2026-09-07', 88.5, 96),
  measure('2026-10-05', 86.9, 95),
  measure('2026-10-26', 85.8, 93.5),
  measure('2026-11-02', 85.4, 93.5),
  measure('2026-11-09', 85, 93),
  measure('2026-11-16', 84.6, 92.5),
  measure('2026-11-23', 84.2, 92, { armCm: 36, thighCm: 58, chestCm: 104 }),
]

/** Pesée horodatée (novembre : Paris = UTC+1). */
const timed = (at: string, kg: number, source: WeighInSource = 'sante') => weighInOf({ at, kg, source })

const onBack = vi.fn()

beforeEach(() => {
  Object.values(api).forEach((fn) => fn.mockReset())
  onBack.mockReset()
  api.fetchMeasurements.mockResolvedValue(MEASURES)
  api.fetchWeighIns.mockResolvedValue([])
  api.saveWeighIn.mockResolvedValue(undefined)
  api.saveTapeMeasurement.mockResolvedValue(undefined)
  // L'heure d'une pesée saisie vient de l'horloge à l'enregistrement.
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(date)
})

afterEach(() => {
  vi.useRealTimers()
})

async function show() {
  const user = userEvent.setup()
  render(<BodyDetail date={date} backLabel="Parcourir" onBack={onBack} />)
  await screen.findByRole('heading', { level: 1, name: 'Corps' })
  await screen.findByText('Poids du matin')
  return user
}

test('corps : dernière pesée du matin, date et tendance', async () => {
  await show()

  const weight = screen.getByRole('region', { name: 'Poids du matin' })
  expect(within(weight).getByText('84,2')).toBeInTheDocument()
  // Le nombre et son unité ne se séparent jamais en fin de ligne : espaces insécables.
  expect(within(weight).getByText(/Pesée du 23\/11/).textContent).toBe(
    'Pesée du 23/11 · −0,4\u00a0kg par semaine sur 3\u00a0semaines',
  )
  expect(within(weight).getByRole('img', { name: /^Poids du matin sur 3 mois, moyenne sur 7 jours/ })).toBeInTheDocument()
  // Une pesée par semaine : une seule courbe, qui relie les pesées par-dessus les jours sans mesure.
  expect(weight.querySelectorAll('path[data-segment]')).toHaveLength(1)
})

test('les périodes 3 mois, 6 mois et 1 an', async () => {
  const user = await show()

  expect(screen.getByRole('radio', { name: '3 mois' })).toBeChecked()
  await user.click(screen.getByRole('radio', { name: '1 an' }))

  expect(screen.getByRole('img', { name: /^Poids du matin sur 1 an/ })).toBeInTheDocument()
})

test('tour de taille : dernière valeur et écart sur 4 semaines', async () => {
  await show()

  const waist = screen.getByRole('region', { name: 'Tour de taille' })
  // Une graduation de la courbe vaut aussi 92 : la valeur se lit par le résumé du graphique.
  expect(within(waist).getByRole('img', { name: 'Tour de taille sur 3 mois : 92 cm à la dernière mesure' })).toBeInTheDocument()
  expect(within(waist).getByText('−1,5 cm en 4 semaines').textContent).toBe('−1,5\u00a0cm en 4\u00a0semaines')
})

test('mensurations : les dernières valeurs et leur date', async () => {
  await show()

  const body = screen.getByRole('region', { name: 'Mensurations' })
  expect(within(body).getByText('le 23/11')).toBeInTheDocument()
  expect(within(body).getByRole('row', { name: /Bras/ })).toHaveTextContent('36 cm')
  expect(within(body).getByRole('row', { name: /Bras/ }).textContent).toContain('36\u00a0cm')
  expect(within(body).getByRole('row', { name: /Cuisse/ })).toHaveTextContent('58 cm')
  expect(within(body).getByRole('row', { name: /Poitrine/ })).toHaveTextContent('104 cm')
})

test('prochaine pesée : aujourd’hui, une semaine après la dernière', async () => {
  await show()

  expect(screen.getByText('Prochaine pesée : aujourd’hui')).toBeInTheDocument()
})

test('prochaine pesée à venir : son jour et sa date', async () => {
  api.fetchMeasurements.mockResolvedValue([...MEASURES.slice(0, -1), measure('2026-11-26', 84.2, 92)])

  await show()

  expect(screen.getByText('Prochaine pesée : jeudi 3 décembre')).toBeInTheDocument()
})

test('corps sans pesée', async () => {
  api.fetchMeasurements.mockResolvedValue([])
  render(<BodyDetail date={date} backLabel="Parcourir" onBack={onBack} />)

  expect(await screen.findByText('Pas encore de pesée')).toBeInTheDocument()
  expect(
    screen.getByText(
      'Le poids du matin arrive de la balance par Apple Santé, ou se saisit avec « Nouvelle mesure » : la courbe et la tendance apparaîtront ici.',
    ),
  ).toBeInTheDocument()
  expect(screen.queryByRole('img')).not.toBeInTheDocument()
  // Rien à comparer : pas de choix de période (conception, §8.4).
  expect(screen.queryByRole('radiogroup', { name: 'Période' })).not.toBeInTheDocument()
  expect(screen.getByText('Prochaine pesée : aujourd’hui')).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Nouvelle mesure' })).toBeInTheDocument()
})

test('Nouvelle mesure : la feuille enregistre, la pesée du jour s’affiche', async () => {
  const user = await show()

  await user.click(screen.getByRole('button', { name: 'Nouvelle mesure' }))
  const sheet = screen.getByRole('dialog', { name: 'Nouvelle mesure' })
  await user.type(within(sheet).getByLabelText('Poids (kg)'), '83,9')
  await user.type(within(sheet).getByLabelText('Tour de taille (cm)'), '91,5')
  await user.click(within(sheet).getByRole('button', { name: 'Enregistrer la mesure' }))

  expect(await within(sheet).findByRole('status')).toHaveTextContent('Mesure enregistrée.')
  // Le poids devient une pesée à l'heure de l'enregistrement, le tour de taille la mesure du jour.
  expect(api.saveWeighIn).toHaveBeenCalledWith({ at: '2026-11-30T07:00:00.000Z', kg: 83.9 })
  expect(api.saveTapeMeasurement).toHaveBeenCalledWith('2026-11-30', {
    waistCm: 91.5,
    armCm: null,
    thighCm: null,
    chestCm: null,
  })
  await user.click(within(sheet).getByRole('button', { name: 'Terminé' }))

  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(within(screen.getByRole('region', { name: 'Poids du matin' })).getByText('83,9')).toBeInTheDocument()
  expect(screen.getByText('Prochaine pesée : lundi 7 décembre')).toBeInTheDocument()
})

test('une mesure non enregistrée reste affichée au retour dans l’app, avec son message', async () => {
  api.saveWeighIn.mockRejectedValue(new Error('Failed to fetch'))
  const user = await show()

  await user.click(screen.getByRole('button', { name: 'Nouvelle mesure' }))
  const sheet = screen.getByRole('dialog', { name: 'Nouvelle mesure' })
  await user.type(within(sheet).getByLabelText('Poids (kg)'), '84,3')
  await user.click(within(sheet).getByRole('button', { name: 'Enregistrer la mesure' }))
  expect(await within(sheet).findByRole('alert')).toHaveTextContent('La mesure n’a pas été enregistrée.')
  await user.click(within(sheet).getByRole('button', { name: 'Fermer' }))
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())

  // Retour dans l'app, le réseau revenu : la base n'a pas la pesée, l'écran la garde.
  act(() => {
    document.dispatchEvent(new Event('visibilitychange'))
  })
  await waitFor(() => expect(api.fetchWeighIns).toHaveBeenCalledTimes(2))

  await waitFor(() =>
    expect(within(screen.getByRole('region', { name: 'Poids du matin' })).getByText('84,3')).toBeInTheDocument(),
  )
  expect(screen.getByRole('alert')).toHaveTextContent(
    'La mesure n’a pas été enregistrée. Elle reste affichée ; réessayez quand le réseau revient.',
  )
})

/** Saisit un poids dans « Nouvelle mesure », dont l'enregistrement échoue, puis ferme la feuille. */
async function enterFailedWeight(user: ReturnType<typeof userEvent.setup>, kg: string) {
  await user.click(screen.getByRole('button', { name: 'Nouvelle mesure' }))
  const sheet = screen.getByRole('dialog', { name: 'Nouvelle mesure' })
  await user.type(within(sheet).getByLabelText('Poids (kg)'), kg)
  await user.click(within(sheet).getByRole('button', { name: 'Enregistrer la mesure' }))
  expect(await within(sheet).findByRole('alert')).toHaveTextContent('La mesure n’a pas été enregistrée.')
  await user.click(within(sheet).getByRole('button', { name: 'Fermer' }))
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
}

// Dernier contrôle du 11/12/2026 : sans rien d'autre à montrer, la saisie ratée restait cachée
// derrière la carte « chargement raté », alors que son message dit « Elle reste affichée ». Puis,
// affichée, elle masquait la lecture ratée : l'écran se présentait comme complet (relecture finale).
test('hors réseau, une mesure saisie sur l’écran qui n’a rien pu lire s’affiche, avec son message, et la lecture ratée reste signalée', async () => {
  api.fetchMeasurements.mockRejectedValue(new Error('Failed to fetch'))
  api.saveWeighIn.mockRejectedValue(new Error('Failed to fetch'))
  const user = userEvent.setup()
  render(<BodyDetail date={date} backLabel="Parcourir" onBack={onBack} />)
  expect(await screen.findByRole('alert')).toHaveTextContent('Les mesures n’ont pas pu être chargées.')

  await enterFailedWeight(user, '84,3')

  expect(within(screen.getByRole('region', { name: 'Poids du matin' })).getByText('84,3')).toBeInTheDocument()
  // La saisie relit l'historique, toujours illisible : les deux messages, et « Réessayer ».
  await waitFor(() => expect(api.fetchMeasurements).toHaveBeenCalledTimes(2))
  await waitFor(() =>
    expect(screen.getAllByRole('alert').map((alert) => alert.textContent)).toEqual([
      'Les mesures n’ont pas pu être chargées.',
      'La mesure n’a pas été enregistrée. Elle reste affichée ; réessayez quand le réseau revient.',
    ]),
  )
  expect(screen.getByRole('button', { name: 'Réessayer' })).toBeInTheDocument()
  // Rien n'affirme ce que contient l'historique, qui n'a pas été lu.
  expect(screen.queryByText(/^Pas encore de pesée/)).not.toBeInTheDocument()
  expect(screen.queryByText(/^Prochaine pesée/)).not.toBeInTheDocument()
  expect(screen.queryByRole('radio', { name: '3 mois' })).not.toBeInTheDocument()
})

test('base vide lue, puis relecture ratée au retour dans l’app : la carte « Réessayer » revient', async () => {
  api.fetchMeasurements.mockResolvedValueOnce([])
  render(<BodyDetail date={date} backLabel="Parcourir" onBack={onBack} />)
  expect(await screen.findByText('Pas encore de pesée')).toBeInTheDocument()

  api.fetchMeasurements.mockRejectedValueOnce(new Error('Failed to fetch'))
  act(() => {
    document.dispatchEvent(new Event('visibilitychange'))
  })

  expect(await screen.findByRole('button', { name: 'Réessayer' })).toBeInTheDocument()
  expect(screen.getAllByRole('alert').map((alert) => alert.textContent)).toEqual([
    'Les mesures n’ont pas pu être chargées.',
  ])
  expect(screen.queryByText('Pas encore de pesée')).not.toBeInTheDocument()
  expect(screen.queryByText(/^Prochaine pesée/)).not.toBeInTheDocument()
})

test('après une lecture ratée, une mesure enregistrée relit l’historique', async () => {
  api.fetchMeasurements.mockRejectedValueOnce(new Error('Failed to fetch'))
  const user = userEvent.setup()
  render(<BodyDetail date={date} backLabel="Parcourir" onBack={onBack} />)
  expect(await screen.findByRole('alert')).toHaveTextContent('Les mesures n’ont pas pu être chargées.')

  await user.click(screen.getByRole('button', { name: 'Nouvelle mesure' }))
  const sheet = screen.getByRole('dialog', { name: 'Nouvelle mesure' })
  await user.type(within(sheet).getByLabelText('Poids (kg)'), '83,9')
  await user.click(within(sheet).getByRole('button', { name: 'Enregistrer la mesure' }))
  expect(await within(sheet).findByRole('status')).toHaveTextContent('Mesure enregistrée.')
  await user.click(within(sheet).getByRole('button', { name: 'Terminé' }))

  // Le réseau revenu, l'historique est lu : le tour de taille, la date de la prochaine pesée.
  expect(await screen.findByRole('region', { name: 'Tour de taille' })).toBeInTheDocument()
  expect(within(screen.getByRole('region', { name: 'Poids du matin' })).getByText('83,9')).toBeInTheDocument()
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  // Le dernier tour de taille date du 23/11 : il est attendu aujourd'hui.
  expect(screen.getByText('Prochaine pesée : aujourd’hui')).toBeInTheDocument()
})

test('une première mesure non enregistrée reste affichée après la relecture du retour dans l’app', async () => {
  api.fetchMeasurements.mockResolvedValue([])
  api.saveWeighIn.mockRejectedValue(new Error('Failed to fetch'))
  const user = userEvent.setup()
  render(<BodyDetail date={date} backLabel="Parcourir" onBack={onBack} />)
  expect(await screen.findByText('Pas encore de pesée')).toBeInTheDocument()

  await enterFailedWeight(user, '84,3')
  act(() => {
    document.dispatchEvent(new Event('visibilitychange'))
  })
  // Pendant la relecture, la saisie reste à l'écran : pas de squelette à sa place.
  expect(document.querySelector('[aria-busy="true"]')).toBeNull()
  await waitFor(() => expect(api.fetchWeighIns).toHaveBeenCalledTimes(2))

  await waitFor(() =>
    expect(within(screen.getByRole('region', { name: 'Poids du matin' })).getByText('84,3')).toBeInTheDocument(),
  )
  expect(screen.getByRole('alert')).toHaveTextContent('La mesure n’a pas été enregistrée.')
  expect(screen.queryByRole('button', { name: 'Réessayer' })).not.toBeInTheDocument()
})

test('chargement en échec : le message, puis Réessayer', async () => {
  api.fetchMeasurements.mockRejectedValueOnce(new Error('Failed to fetch'))
  const user = userEvent.setup()
  render(<BodyDetail date={date} backLabel="Parcourir" onBack={onBack} />)

  expect(await screen.findByRole('alert')).toHaveTextContent('Les mesures n’ont pas pu être chargées.')
  await user.click(screen.getByRole('button', { name: 'Réessayer' }))

  expect(await screen.findByText('Poids du matin')).toBeInTheDocument()
})

test('deux pesées suffisent à une courbe', async () => {
  api.fetchMeasurements.mockResolvedValue([measure('2026-11-23', 84.2, 92), measure('2026-11-30', 84, 91.8)])

  await show()

  const weight = screen.getByRole('region', { name: 'Poids du matin' })
  expect(within(weight).getByRole('img', { name: /^Poids du matin sur 3 mois/ })).toBeInTheDocument()
  expect(weight.querySelectorAll('path[data-segment]')).toHaveLength(1)
  expect(weight.textContent).not.toContain('NaN')
})

// Deux pesées par jour (11/12/2026).
/** Une pesée du matin par jour, du 24 au 30 novembre : 85 et 84 en alternance. */
const DAILY = Array.from({ length: 7 }, (_, i) =>
  timed(`2026-11-${String(24 + i).padStart(2, '0')}T06:10:00Z`, i % 2 === 0 ? 85 : 84),
)

test('la courbe trace la moyenne sur 7 jours des poids du matin, le chiffre reste la dernière pesée', async () => {
  api.fetchMeasurements.mockResolvedValue([])
  api.fetchWeighIns.mockResolvedValue(DAILY)

  await show()

  const weight = screen.getByRole('region', { name: 'Poids du matin' })
  expect(weight.querySelector('.carte__chiffre')).toHaveTextContent('85')
  // (85 + 84 + 85 + 84 + 85 + 84 + 85) / 7 = 84,57 : la courbe ne montre pas l'écart d'un jour à l'autre.
  const summary = 'Poids du matin sur 3 mois, moyenne sur 7 jours : 84,6 kg à la dernière pesée'
  expect(within(weight).getByRole('img', { name: summary })).toBeInTheDocument()
  const values = within(within(weight).getByRole('list', { name: summary }))
    .getAllByRole('listitem')
    .map((item) => item.textContent)
  expect(values).toEqual([
    '24 novembre : 85 kg',
    '25 novembre : 84,5 kg',
    '26 novembre : 84,7 kg',
    '27 novembre : 84,5 kg',
    '28 novembre : 84,6 kg',
    '29 novembre : 84,5 kg',
    '30 novembre : 84,6 kg',
  ])
})

test('une pesée par jour se lit comme une courbe, sans marqueurs', async () => {
  api.fetchMeasurements.mockResolvedValue([])
  api.fetchWeighIns.mockResolvedValue(DAILY)
  await show()

  const daily = screen.getByRole('region', { name: 'Poids du matin' })
  expect(daily.querySelectorAll('circle[data-marker]')).toHaveLength(0)
})

test('des pesées hebdomadaires sont marquées une à une', async () => {
  await show()

  const weekly = screen.getByRole('region', { name: 'Poids du matin' })
  expect(weekly.querySelectorAll('circle[data-marker]').length).toBeGreaterThan(1)
})

test('matin et soir des 7 derniers jours, du plus récent au plus ancien', async () => {
  api.fetchMeasurements.mockResolvedValue([])
  api.fetchWeighIns.mockResolvedValue([
    // Il y a 7 jours : hors du tableau.
    timed('2026-11-23T18:40:00Z', 85.9),
    timed('2026-11-24T06:05:00Z', 84.8),
    timed('2026-11-29T06:10:00Z', 84.3),
    timed('2026-11-29T18:30:00Z', 85.2),
    timed('2026-11-30T06:00:00Z', 84.1),
  ])

  await show()

  const pairs = screen.getByRole('region', { name: 'Matin et soir' })
  expect(within(pairs).getAllByRole('columnheader').map((header) => header.textContent)).toEqual([
    'Jour',
    'Matin (kg)',
    'Soir (kg)',
  ])
  const rows = within(pairs).getAllByRole('row').slice(1)
  expect(rows.map((row) => [...row.children].map((cell) => cell.textContent))).toEqual([
    ['Aujourd’hui', '84,1', '—'],
    ['Hier', '84,3', '85,2'],
    ['Mardi', '84,8', '—'],
  ])
  expect(
    within(pairs).getByText(
      'La tendance suit le poids du matin : la première pesée de la balance avant midi, ou votre dernière saisie à la main de la matinée. Le soir, le poids varie avec les repas et la journée : il est là pour information.',
    ),
  ).toBeInTheDocument()
})

test('sans pesée du soir, pas de carte Matin et soir', async () => {
  api.fetchMeasurements.mockResolvedValue([])
  api.fetchWeighIns.mockResolvedValue(DAILY)

  await show()

  expect(screen.queryByRole('region', { name: 'Matin et soir' })).not.toBeInTheDocument()
})

test('la balance envoie le poids : la ligne du bas annonce le tour de taille', async () => {
  api.fetchWeighIns.mockResolvedValue([timed('2026-11-30T06:00:00Z', 84.1)])

  await show()

  // Dernier tour de taille le 23 novembre : il est dû aujourd'hui.
  expect(screen.getByText('Prochain tour de taille : aujourd’hui')).toBeInTheDocument()
  expect(screen.queryByText(/Prochaine pesée/)).not.toBeInTheDocument()
})

test('le poids d’Apple Santé seul, sans aucune autre mesure : les périodes et la courbe s’affichent', async () => {
  api.fetchMeasurements.mockResolvedValue([])
  api.fetchWeighIns.mockResolvedValue(DAILY)

  await show()

  expect(screen.getByRole('radiogroup', { name: 'Période' })).toBeInTheDocument()
  expect(within(screen.getByRole('region', { name: 'Poids du matin' })).getByRole('img')).toBeInTheDocument()
  expect(screen.queryByRole('region', { name: 'Tour de taille' })).not.toBeInTheDocument()
})

// Explication de chaque chiffre (item 8, 11/12/2026). Le coach reçoit déjà les pesées et le tour de
// taille : leur « i » ne transmet rien. Il ne reçoit pas les mensurations : leur « i » transmet celles
// affichées, avec leur date.
async function showInApp(explain = vi.fn()) {
  const user = userEvent.setup()
  render(
    <ExplainContext.Provider value={explain}>
      <BodyDetail date={date} backLabel="Parcourir" onBack={onBack} />
    </ExplainContext.Provider>,
  )
  await screen.findByText('Poids du matin')
  return { user, explain }
}

test('dans l’app, un « i » par chiffre, hors des titres ; seules les mensurations transmettent leurs valeurs', async () => {
  const { user, explain } = await showInApp()

  // Les régions gardent le nom de leur titre : le « i » est à côté, pas dedans.
  const weight = screen.getByRole('region', { name: 'Poids du matin' })
  const waist = screen.getByRole('region', { name: 'Tour de taille' })
  const body = screen.getByRole('region', { name: 'Mensurations' })
  await user.click(within(weight).getByRole('button', { name: 'Comprendre : Poids' }))
  await user.click(within(waist).getByRole('button', { name: 'Comprendre : Tour de taille' }))
  await user.click(within(body).getByRole('button', { name: 'Comprendre : Mensurations' }))

  expect(explain.mock.calls.map(([request]) => request)).toEqual([
    { topic: 'poids', shown: null },
    { topic: 'tour-de-taille', shown: null },
    { topic: 'mensurations', shown: 'bras 36\u00a0cm, cuisse 58\u00a0cm, poitrine 104\u00a0cm, le 23/11' },
  ])
  // La date reste à droite du titre, hors du « i ».
  expect(within(body).getByText('le 23/11')).toBeInTheDocument()
})

test('une mensuration manquante ne s’écrit pas dans la question au coach', async () => {
  api.fetchMeasurements.mockResolvedValue([measure('2026-11-23', 84.2, 92, { armCm: 36.5, chestCm: 104 })])
  const { user, explain } = await showInApp()

  await user.click(screen.getByRole('button', { name: 'Comprendre : Mensurations' }))

  expect(explain).toHaveBeenCalledWith({ topic: 'mensurations', shown: 'bras 36,5\u00a0cm, poitrine 104\u00a0cm, le 23/11' })
})

test('hors de l’app, aucun « i »', async () => {
  await show()

  expect(screen.queryByRole('button', { name: /^Comprendre/ })).not.toBeInTheDocument()
})
