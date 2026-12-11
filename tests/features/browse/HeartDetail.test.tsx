import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, test, vi } from 'vitest'
import { DATE, silentWatch, watchData } from './fixtures'

const health = vi.hoisted(() => ({ useHealth: vi.fn() }))

vi.mock('../../../src/features/health/useHealth', () => health)

import { HeartDetail } from '../../../src/features/browse/HeartDetail'
import { ExplainContext } from '../../../src/features/explain/explainContext'

beforeEach(() => {
  health.useHealth.mockReturnValue({ loading: false, error: false, data: watchData(), reload: vi.fn() })
})

const show = () => render(<HeartDetail date={DATE} backLabel="Parcourir" onBack={vi.fn()} />)

test('fréquence au repos et variabilité, chacune avec son habitude', () => {
  show()

  expect(screen.getByRole('heading', { level: 1, name: 'Cœur' })).toBeInTheDocument()
  // La moyenne se lit aussi dans le résumé du graphique (une graduation peut valoir 57).
  const resting = screen.getByRole('region', { name: 'Fréquence au repos' })
  expect(within(resting).getByRole('img', { name: /57 bpm en moyenne, habitude 56/ })).toBeInTheDocument()
  expect(within(resting).getByText('bpm')).toBeInTheDocument()
  expect(within(resting).getByText('Moyenne des 7 derniers jours · habitude 56')).toBeInTheDocument()
  const hrv = screen.getByRole('region', { name: 'Variabilité' })
  expect(within(hrv).getByRole('img', { name: /44 ms en moyenne, habitude 46/ })).toBeInTheDocument()
  expect(within(hrv).getByText('Moyenne des 7 derniers jours · habitude 46')).toBeInTheDocument()
})

test('cœur : habitude nommée et note sans avis médical', () => {
  show()

  expect(screen.getAllByText('habitude (médiane des 28 jours précédents)').length).toBeGreaterThan(0)
  expect(document.querySelectorAll('[data-baseline]').length).toBe(2)
  expect(
    screen.getByText(
      'Ces repères comparent vos chiffres à vos propres habitudes. Une fréquence au repos plus haute ou une variabilité plus basse signalent une récupération moins bonne, pas un problème de santé.',
    ),
  ).toBeInTheDocument()
})

test('VO2 max en points, avec l’écart sur 8 semaines', () => {
  show()

  const vo2 = screen.getByRole('region', { name: 'Forme cardio (VO2 max)' })
  expect(within(vo2).getByText('41,2')).toBeInTheDocument()
  expect(within(vo2).getByText('+0,8 en 8 semaines')).toBeInTheDocument()
})

test('la période change la moyenne annoncée', async () => {
  const user = userEvent.setup()
  show()

  await user.click(screen.getByRole('radio', { name: '1 mois' }))

  expect(
    within(screen.getByRole('region', { name: 'Fréquence au repos' })).getByText(/^Moyenne des 30 derniers jours/),
  ).toBeInTheDocument()
})

test('montre arrêtée depuis plus de 14 jours : état vide', () => {
  health.useHealth.mockReturnValue({ loading: false, error: false, data: silentWatch(), reload: vi.fn() })

  show()

  expect(screen.getAllByText('Pas de données de la montre sur cette période').length).toBeGreaterThan(0)
  expect(document.body.textContent).not.toMatch(/NaN|Infinity/)
})

test('au premier chargement, la forme du contenu, pas un faux « pas de données »', () => {
  health.useHealth.mockReturnValue({ loading: true, error: false, data: null, reload: vi.fn() })

  show()

  expect(screen.getByRole('status')).toHaveTextContent('Chargement…')
  expect(screen.queryByText('Pas de données de la montre sur cette période')).not.toBeInTheDocument()
  expect(screen.queryByText('Pas encore de mesure de VO2 max')).not.toBeInTheDocument()
})

test('lecture en échec : le message et Réessayer, pas un faux « pas de données »', async () => {
  const user = userEvent.setup()
  const reload = vi.fn()
  health.useHealth.mockReturnValue({ loading: false, error: true, data: null, reload })

  show()

  expect(screen.getByRole('alert')).toHaveTextContent('Les données de la montre n’ont pas pu être lues.')
  expect(screen.queryByText('Pas de données de la montre sur cette période')).not.toBeInTheDocument()
  expect(screen.queryByText('Pas encore de mesure de VO2 max')).not.toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Réessayer' }))
  expect(reload).toHaveBeenCalled()
})

// Explication de chaque chiffre (item 8, 11/12/2026). Le coach reçoit déjà la fréquence au repos et
// la variabilité : leur « i » ne transmet rien. Il ne reçoit pas la VO2 max : son « i » transmet la
// dernière mesure et l'écart sur 8 semaines, comme affichés.
function showInApp(explain = vi.fn()) {
  render(
    <ExplainContext.Provider value={explain}>
      <HeartDetail date={DATE} backLabel="Parcourir" onBack={vi.fn()} />
    </ExplainContext.Provider>,
  )
  return explain
}

test('dans l’app, un « i » par chiffre, hors des titres ; seule la VO2 max transmet son chiffre', async () => {
  const user = userEvent.setup()
  const explain = showInApp()

  // Les régions gardent le nom de leur titre : le « i » est à côté, pas dedans.
  const resting = screen.getByRole('region', { name: 'Fréquence au repos' })
  const hrv = screen.getByRole('region', { name: 'Variabilité' })
  const vo2 = screen.getByRole('region', { name: 'Forme cardio (VO2 max)' })
  await user.click(within(resting).getByRole('button', { name: 'Comprendre : Fréquence au repos' }))
  await user.click(within(hrv).getByRole('button', { name: 'Comprendre : Variabilité cardiaque' }))
  await user.click(within(vo2).getByRole('button', { name: 'Comprendre : Forme cardio (VO2 max)' }))

  expect(explain.mock.calls.map(([request]) => request)).toEqual([
    { topic: 'frequence-repos', shown: null },
    { topic: 'variabilite', shown: null },
    { topic: 'vo2max', shown: '41,2\u00a0ml/kg/min, +0,8 en 8\u00a0semaines' },
  ])
})

test('VO2 max sans mesure d’il y a 8 semaines : la dernière seule ; sans aucune mesure : rien de transmis', async () => {
  const user = userEvent.setup()
  const withoutOld = watchData().daily.filter((entry) => !(entry.metric === 'vo2max' && entry.day === '2026-10-04'))
  health.useHealth.mockReturnValue({ loading: false, error: false, data: watchData({ daily: withoutOld }), reload: vi.fn() })
  const explain = showInApp()

  await user.click(screen.getByRole('button', { name: 'Comprendre : Forme cardio (VO2 max)' }))
  expect(explain).toHaveBeenLastCalledWith({ topic: 'vo2max', shown: '41,2\u00a0ml/kg/min' })

  cleanup()
  const none = watchData().daily.filter((entry) => entry.metric !== 'vo2max')
  health.useHealth.mockReturnValue({ loading: false, error: false, data: watchData({ daily: none }), reload: vi.fn() })
  showInApp(explain)

  expect(screen.getByText('Pas encore de mesure de VO2 max')).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Comprendre : Forme cardio (VO2 max)' }))
  expect(explain).toHaveBeenLastCalledWith({ topic: 'vo2max', shown: null })
})
