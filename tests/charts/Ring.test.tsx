import { render, screen } from '@testing-library/react'
import { expect, test } from 'vitest'
import { Ring } from '../../src/charts/Ring'

test('l’anneau se nomme et plafonne sa part', () => {
  const { rerender } = render(
    <Ring value={64} target={120} floor={100} tone="proteines" label="64 g sur 120 g, plancher 100 g" />,
  )
  expect(screen.getByRole('img', { name: '64 g sur 120 g, plancher 100 g' })).toHaveAttribute('data-fraction', '0.53')
  expect(document.querySelector('[data-floor]')).not.toBeNull()

  rerender(<Ring value={150} target={120} tone="proteines" label="150 g" />)
  expect(screen.getByRole('img', { name: '150 g' })).toHaveAttribute('data-fraction', '1')
  expect(document.querySelector('[data-floor]')).toBeNull()
})

test('à zéro, l’anneau ne dessine pas d’arc', () => {
  render(<Ring value={0} target={120} tone="proteines" label="0 g" />)
  expect(screen.getByRole('img', { name: '0 g' })).toHaveAttribute('data-fraction', '0')
  expect(document.querySelector('[data-arc]')).toBeNull()
})

test('le centre de l’anneau affiche son contenu, sans le lire deux fois', () => {
  render(
    <Ring value={64} target={120} tone="proteines" label="64 g sur 120 g">
      <strong>64 g</strong>
    </Ring>,
  )
  expect(screen.getByText('64 g')).toBeInTheDocument()
  expect(screen.getByRole('img', { name: '64 g sur 120 g' })).toBeInTheDocument()
})
