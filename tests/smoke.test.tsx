import { render, screen } from '@testing-library/react'

test('la chaîne de test rend un composant React', () => {
  render(<h1>Suivi sport</h1>)
  expect(screen.getByRole('heading', { name: 'Suivi sport' })).toBeInTheDocument()
})
