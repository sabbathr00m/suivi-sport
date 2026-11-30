import { fireEvent, render, screen, within } from '@testing-library/react'
import { expect, test, vi } from 'vitest'
import { LineChart, type Point } from '../../src/charts/LineChart'

let day = 22
const pt = (value: number | null): Point => ({ day: `2026-11-${++day}`, value })
const series = () => {
  day = 22
  return [pt(56), pt(null), pt(57), pt(58)]
}

const bpm = (value: number) => `${value} bpm`

test('une valeur nulle coupe la courbe', () => {
  render(
    <LineChart
      points={series()}
      domain={[53, 61]}
      ticks={[54, 57, 60]}
      tone="coeur"
      summary="Fréquence au repos"
      baseline={{ value: 56, label: 'habitude' }}
    />,
  )
  expect(document.querySelectorAll('path[data-segment]')).toHaveLength(2)
  expect(document.querySelector('[data-baseline]')).not.toBeNull()
  expect(screen.getByText('habitude')).toBeInTheDocument()
  expect(screen.getByRole('img', { name: 'Fréquence au repos' })).toBeInTheDocument()
})

test('le dernier point est mis en avant, les marqueurs seulement sur demande', () => {
  const { rerender } = render(
    <LineChart points={series()} domain={[53, 61]} ticks={[54, 57, 60]} tone="coeur" summary="FC" />,
  )
  expect(document.querySelectorAll('[data-marker]')).toHaveLength(0)
  expect(document.querySelector('[data-last]')).not.toBeNull()

  rerender(<LineChart points={series()} domain={[53, 61]} ticks={[54, 57, 60]} tone="coeur" summary="FC" markers />)
  expect(document.querySelectorAll('[data-marker]')).toHaveLength(3)
})

test('en points seuls, aucun trait ne relie deux mesures, même de deux jours qui se suivent', () => {
  render(<LineChart points={series()} domain={[53, 61]} ticks={[54, 57, 60]} tone="coeur" summary="VO2 max" pointsOnly />)

  expect(document.querySelectorAll('path[data-segment]')).toHaveLength(0)
  expect(document.querySelectorAll('[data-marker]')).toHaveLength(3)
  expect(document.querySelector('[data-last]')).not.toBeNull()
})

test('mesures espacées : la courbe les relie par-dessus les jours sans mesure', () => {
  render(<LineChart points={series()} domain={[53, 61]} ticks={[54, 57, 60]} tone="corps" summary="Poids" markers joinGaps />)

  expect(document.querySelectorAll('path[data-segment]')).toHaveLength(1)
  expect(document.querySelectorAll('[data-marker]')).toHaveLength(3)
})

test('une valeur hors du domaine reste dans le tracé', () => {
  day = 22
  render(<LineChart points={[pt(56), pt(120)]} domain={[53, 61]} ticks={[54, 57, 60]} tone="coeur" summary="FC" />)
  const last = document.querySelector('[data-last]')!
  expect(Number(last.getAttribute('cy'))).toBeGreaterThanOrEqual(0)
})

test('l’étiquette de fin et les dates de l’axe', () => {
  render(
    <LineChart
      points={series()}
      domain={[53, 61]}
      ticks={[54, 57, 60]}
      tone="coeur"
      summary="FC"
      endLabel="58 bpm"
      xLabels={[
        { index: 0, label: '23 nov.' },
        { index: 3, label: '26 nov.' },
      ]}
    />,
  )
  expect(screen.getByText('58 bpm')).toBeInTheDocument()
  expect(screen.getByText('23 nov.')).toBeInTheDocument()
  expect(screen.getByText('26 nov.')).toBeInTheDocument()
})

test('les valeurs restent lisibles par un lecteur d’écran', () => {
  render(<LineChart points={series()} domain={[53, 61]} ticks={[54, 57, 60]} tone="coeur" summary="FC" format={bpm} />)
  const list = screen.getByRole('list', { name: 'FC' })
  expect(within(list).getAllByRole('listitem')).toHaveLength(3)
  expect(within(list).getByText('26 novembre : 58 bpm')).toBeInTheDocument()
})

test('toucher la courbe affiche la valeur et la date du point le plus proche', () => {
  render(<LineChart points={series()} domain={[53, 61]} ticks={[54, 57, 60]} tone="coeur" summary="FC" format={bpm} />)
  const plot = screen.getByRole('img', { name: 'FC' })
  vi.spyOn(plot, 'getBoundingClientRect').mockReturnValue({
    left: 0,
    top: 0,
    width: 320,
    height: 150,
    right: 320,
    bottom: 150,
    x: 0,
    y: 0,
    toJSON: () => ({}),
  })

  fireEvent.pointerDown(plot, { clientX: 2 })

  expect(screen.getByRole('status')).toHaveTextContent('23 novembre : 56 bpm')
})

test('sans aucune valeur, rien n’est inventé', () => {
  day = 22
  render(<LineChart points={[pt(null), pt(null)]} domain={[53, 61]} ticks={[54, 57, 60]} tone="coeur" summary="FC" />)
  expect(document.querySelectorAll('path[data-segment]')).toHaveLength(0)
  expect(document.querySelector('[data-last]')).toBeNull()
  expect(document.body.innerHTML).not.toContain('NaN')
})
