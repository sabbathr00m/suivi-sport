import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test, vi } from 'vitest'
import { BackButton } from '../../src/ui/BackButton'
import { CardHeader } from '../../src/ui/Card'
import { Chip } from '../../src/ui/Chip'
import { Segmented } from '../../src/ui/Segmented'
import { StatTile } from '../../src/ui/StatTile'

test('le contrôle segmenté coche l’option choisie', async () => {
  const user = userEvent.setup()
  const onChange = vi.fn()
  render(
    <Segmented
      label="Période"
      options={[
        { value: '7j', label: '7 jours' },
        { value: '1m', label: '1 mois' },
      ]}
      value="7j"
      onChange={onChange}
    />,
  )

  expect(screen.getByRole('radiogroup', { name: 'Période' })).toBeInTheDocument()
  expect(screen.getByRole('radio', { name: '7 jours' })).toHaveAttribute('aria-checked', 'true')
  expect(screen.getByRole('radio', { name: '1 mois' })).toHaveAttribute('aria-checked', 'false')
  await user.click(screen.getByRole('radio', { name: '1 mois' }))
  expect(onChange).toHaveBeenCalledWith('1m')
})

test('une pastille se lit libellé puis valeur', async () => {
  const user = userEvent.setup()
  const onClick = vi.fn()
  render(<Chip icon="sommeil" tone="sommeil" label="Sommeil" value="6 h 40" onClick={onClick} />)

  await user.click(screen.getByRole('button', { name: 'Sommeil : 6 h 40' }))
  expect(onClick).toHaveBeenCalled()
})

test('une tuile à surveiller porte l’icône nommée', () => {
  render(<StatTile icon="activite" tone="activite" label="Pas" value="7 450" sub="par jour · objectif 8 000" warning />)

  expect(screen.getByRole('img', { name: 'À surveiller' })).toBeInTheDocument()
  expect(screen.getByText('7 450')).toBeInTheDocument()
  expect(screen.getByText('par jour · objectif 8 000')).toBeInTheDocument()
})

test('une tuile sans alerte n’en affiche pas', () => {
  render(<StatTile icon="sommeil" tone="sommeil" label="Sommeil" value="7 h 03" />)

  expect(screen.queryByRole('img', { name: 'À surveiller' })).not.toBeInTheDocument()
})

test('l’en-tête de carte ouvre le détail', async () => {
  const user = userEvent.setup()
  const onOpen = vi.fn()
  render(<CardHeader icon="seance" tone="seance" title="Séance" detail="Bas du corps A" onOpen={onOpen} />)

  expect(screen.getByRole('heading', { name: 'Séance' })).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Voir le détail : Séance' }))
  expect(onOpen).toHaveBeenCalled()
})

// Explication d'un chiffre (item 8, 11/12/2026) : le bouton d'information suit le titre, hors du h2
// (le titre et la région qu'il nomme restent lus seuls), et dans une tuile il suit le libellé,
// l'icône d'attention restant à droite.
test('l’en-tête de carte pose son bouton d’information juste après le titre, hors du h2', () => {
  render(
    <CardHeader
      icon="sommeil"
      tone="sommeil"
      title="Sommeil"
      detail="Cette nuit"
      info={<button type="button">Comprendre : Sommeil</button>}
    />,
  )

  const heading = screen.getByRole('heading', { name: 'Sommeil' })
  const info = screen.getByRole('button', { name: 'Comprendre : Sommeil' })
  expect(heading).not.toContainElement(info)
  expect(heading.nextElementSibling).toBe(info)
})

test('une tuile pose son bouton d’information après le libellé, avant l’alerte', () => {
  render(
    <StatTile
      icon="coeur"
      tone="coeur"
      label="Fréquence au repos"
      value="56"
      unit="bpm"
      warning
      info={<button type="button">Comprendre : Fréquence au repos</button>}
    />,
  )

  const tile = screen.getByRole('group', { name: 'Fréquence au repos' })
  const info = within(tile).getByRole('button', { name: 'Comprendre : Fréquence au repos' })
  expect(info.parentElement).toHaveClass('tuile__libelle')
  expect(info.compareDocumentPosition(within(tile).getByRole('img', { name: 'À surveiller' }))).toBe(Node.DOCUMENT_POSITION_FOLLOWING)
})

test('le bouton retour nomme la page précédente', async () => {
  const user = userEvent.setup()
  const onClick = vi.fn()
  render(<BackButton label="Parcourir" onClick={onClick} />)

  await user.click(screen.getByRole('button', { name: 'Retour : Parcourir' }))
  expect(onClick).toHaveBeenCalled()
})
