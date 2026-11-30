import { render, screen } from '@testing-library/react'
import { expect, test } from 'vitest'
import { Icon, ICON_NAMES } from '../../src/ui/Icon'

test('chaque icône de l’annexe A se dessine', () => {
  expect(ICON_NAMES).toHaveLength(21)
  for (const name of ICON_NAMES) {
    const { container, unmount } = render(<Icon name={name} />)
    const svg = container.querySelector('svg')
    expect(svg, name).toHaveAttribute('aria-hidden', 'true')
    expect(svg?.childElementCount, name).toBeGreaterThan(0)
    unmount()
  }
})

test('une icône avec libellé est une image nommée', () => {
  render(<Icon name="attention" label="À surveiller" />)
  expect(screen.getByRole('img', { name: 'À surveiller' })).toBeInTheDocument()
})
