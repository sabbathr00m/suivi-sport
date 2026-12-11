import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test, vi } from 'vitest'
import { ExplainContext } from '../../../src/features/explain/explainContext'
import { WatchTiles, WeekTiles } from '../../../src/features/review/WeekTiles'
import type { HealthStats } from '../../../src/lib/domain/health'
import type { WeekStats } from '../../../src/lib/domain/weeklyReview'

// Explication de chaque chiffre (item 8, 11/12/2026) : chaque tuile du Bilan a son « i ». Le coach
// reçoit déjà ces chiffres, sauf la VO2 max : seule sa tuile transmet ce qu'elle affiche.

const health: HealthStats = {
  steps: { averagePerDay: 7450, daysMeasured: 5, daysAtTarget: 3, target: 8000 },
  sleep: { averageHours: 6.67, nightsMeasured: 5, shortNights: 2 },
  restingHr: { averageBpm: 61, daysMeasured: 5, baselineBpm: 56 },
  hrv: { averageMs: 38, daysMeasured: 5, baselineMs: 45 },
  vo2max: { last: 41.2, delta8Weeks: 0.8 },
  workouts: [],
  missingDays: 2,
  lastSyncAt: '2026-12-07T05:12:00Z',
}

// La semaine du 30 novembre au 6 décembre.
const stats: WeekStats = {
  from: '2026-11-30',
  to: '2026-12-06',
  sessions: { done: 3, planned: 4 },
  protein: { daysMet: 5, daysLogged: 6, targetG: 120 },
  weight: { averageKg: 84.5, trendKgPerWeek: -0.26 },
  waist: { lastCm: 96.5, deltaCm4Weeks: -1.5 },
  health,
}

const labels = () => screen.getAllByRole('button', { name: /^Comprendre : / }).map((button) => button.getAttribute('aria-label'))

test('hors de l’app (sans fournisseur), aucune tuile n’a de « i »', () => {
  render(<WeekTiles stats={stats} weighIn={84.2} signals={[]} watch />)

  expect(screen.queryAllByRole('button')).toEqual([])
})

test('dans l’app, chaque tuile a son « i » ; seule la VO2 max transmet son chiffre', async () => {
  const user = userEvent.setup()
  const explain = vi.fn()
  render(
    <ExplainContext.Provider value={explain}>
      <WeekTiles stats={stats} weighIn={84.2} signals={[]} watch />
    </ExplainContext.Provider>,
  )

  expect(labels()).toEqual([
    'Comprendre : Séances de la semaine',
    'Comprendre : Jours à la cible',
    'Comprendre : Poids',
    'Comprendre : Tour de taille',
    'Comprendre : Pas',
    'Comprendre : Sommeil',
    'Comprendre : Fréquence au repos',
    'Comprendre : Variabilité cardiaque',
    'Comprendre : Forme cardio (VO2 max)',
  ])
  // La tuile du poids se reconnaît à son chiffre, pas à son libellé, que l'item 9 renomme.
  expect(screen.getByRole('button', { name: 'Comprendre : Poids' }).closest('[role="group"]')).toHaveTextContent('84,2')

  for (const button of screen.getAllByRole('button', { name: /^Comprendre : / })) await user.click(button)
  expect(explain.mock.calls.map(([request]) => request)).toEqual([
    { topic: 'seances-semaine', shown: null },
    { topic: 'proteines-semaine', shown: null },
    { topic: 'poids', shown: null },
    { topic: 'tour-de-taille', shown: null },
    { topic: 'pas', shown: null },
    { topic: 'sommeil', shown: null },
    { topic: 'frequence-repos', shown: null },
    { topic: 'variabilite', shown: null },
    { topic: 'vo2max', shown: '41,2\u00a0ml/kg/min, +0,8 en 8\u00a0semaines' },
  ])
})

test('les tuiles de la montre seules (Bilan sans semaine) ont leur « i » ; sans VO2 max, ni tuile ni « i »', () => {
  render(
    <ExplainContext.Provider value={vi.fn()}>
      <WatchTiles health={{ ...health, vo2max: { last: null, delta8Weeks: null } }} warned={new Set()} />
    </ExplainContext.Provider>,
  )

  expect(labels()).toEqual([
    'Comprendre : Pas',
    'Comprendre : Sommeil',
    'Comprendre : Fréquence au repos',
    'Comprendre : Variabilité cardiaque',
  ])
})
