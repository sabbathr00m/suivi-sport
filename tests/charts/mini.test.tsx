import { render } from '@testing-library/react'
import { expect, test } from 'vitest'
import { MiniBars } from '../../src/charts/MiniBars'
import { MiniLine } from '../../src/charts/MiniLine'

test('les mini-colonnes sont décoratives, la dernière peut ressortir', () => {
  const { container } = render(<MiniBars values={[4, 6, 0, 8]} max={8} tone="activite" emphasizeLast />)
  const svg = container.querySelector('svg')!
  expect(svg).toHaveAttribute('aria-hidden', 'true')
  const bars = container.querySelectorAll('rect')
  expect(bars).toHaveLength(4)
  expect([...bars].filter((rect) => rect.getAttribute('data-muted') === 'true')).toHaveLength(3)
  expect(container.innerHTML).not.toContain('NaN')
})

test('en grand, les mini-graphiques couvrent la largeur d’une tuile', () => {
  const bars = render(<MiniBars values={[6, 7, 0]} max={9} tone="sommeil" wide />)
  expect(bars.container.querySelector('svg')).toHaveAttribute('viewBox', '0 0 120 32')
  expect(bars.container.querySelector('svg')).toHaveClass('mini--large')

  const line = render(<MiniLine values={[56, 57, 55]} tone="coeur" wide />)
  expect(line.container.querySelector('svg')).toHaveAttribute('viewBox', '0 0 148 32')
  expect(line.container.querySelector('svg')).toHaveClass('mini--large')
  expect(line.container.innerHTML).not.toContain('NaN')
})

test('la mini-courbe tient avec une valeur, ou des valeurs égales', () => {
  const single = render(<MiniLine values={[56]} tone="coeur" />)
  expect(single.container.querySelector('svg')).toHaveAttribute('aria-hidden', 'true')
  expect(single.container.innerHTML).not.toContain('NaN')

  const flat = render(<MiniLine values={[56, 56, 56]} tone="coeur" />)
  expect(flat.container.querySelector('path')).not.toBeNull()
  expect(flat.container.innerHTML).not.toContain('NaN')
})

test('un jour sans mesure laisse un vide, jamais une colonne à zéro', () => {
  const { container } = render(<MiniBars values={[4, null, 0]} max={8} tone="sommeil" />)
  const bars = [...container.querySelectorAll('rect')]

  // Le zéro mesuré garde son trait ; le jour sans mesure n'a rien.
  expect(bars).toHaveLength(2)
  // Le vide garde sa place : la colonne du troisième jour reste au troisième rang.
  const step = Number(bars[0].getAttribute('width')) + 2
  expect(Number(bars[1].getAttribute('x'))).toBeCloseTo(2 * step)
  expect(container.innerHTML).not.toContain('NaN')
})
