import { render, screen, within } from '@testing-library/react'
import { expect, test } from 'vitest'
import { SegmentedBar } from '../../src/charts/SegmentedBar'

// Nuit de la maquette 4:2 : 12 min d'éveil, 1 h 22 de paradoxal, 4 h 02 de léger, 1 h 04 de profond.
const NIGHT = [
  { key: 'eveil', label: 'Éveil', minutes: 12, display: '12 min', color: '#aeaeb2' },
  { key: 'paradoxal', label: 'Paradoxal', minutes: 82, display: '1 h 22', color: '#9c9af2' },
  { key: 'leger', label: 'Léger', minutes: 242, display: '4 h 02', color: '#5856d6' },
  { key: 'profond', label: 'Profond', minutes: 64, display: '1 h 04', color: '#2e2c8c' },
]

test('la barre segmentée n’imprime que ce qui tient', () => {
  render(<SegmentedBar parts={NIGHT} summary="Nuit de 6 h 40" />)
  expect(screen.getByText('Éveil 12 min')).toBeInTheDocument()
  expect(screen.getByText('4 h 02')).toBeInTheDocument()
  expect(screen.getByText('Léger')).toBeInTheDocument()
  expect(screen.queryByText('Léger 4 h 02')).toBeNull()
})

test('l’encre suit la clarté du bloc', () => {
  render(<SegmentedBar parts={NIGHT} summary="Nuit de 6 h 40" />)
  expect(screen.getByText('4 h 02')).toHaveAttribute('data-ink', 'clair')
  expect(screen.getByText('1 h 22')).toHaveAttribute('data-ink', 'sombre')
})

test('la nuit reste lisible par un lecteur d’écran', () => {
  render(<SegmentedBar parts={NIGHT} summary="Nuit de 6 h 40" />)
  expect(screen.getByRole('img', { name: 'Nuit de 6 h 40' })).toBeInTheDocument()
  const list = screen.getByRole('list', { name: 'Nuit de 6 h 40' })
  expect(within(list).getAllByRole('listitem')).toHaveLength(4)
  expect(within(list).getByText('Éveil : 12 min')).toBeInTheDocument()
})

test('une nuit sans durée ne dessine rien', () => {
  const { container } = render(
    <SegmentedBar parts={NIGHT.map((part) => ({ ...part, minutes: 0 }))} summary="Nuit vide" />,
  )
  expect(container).toBeEmptyDOMElement()
})
