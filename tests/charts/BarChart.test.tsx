import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test } from 'vitest'
import { BarChart, type Bar } from '../../src/charts/BarChart'
import { formatCount } from '../../src/lib/format'

const bar = (label: string, value: number | null): Bar => ({
  key: label,
  label,
  value,
  display: value === null ? 'pas de mesure' : `${formatCount(value)} pas`,
})

const week = [bar('L', 7820), bar('M', null), bar('M2', 5250)]

test('une valeur manquante ne dessine pas de colonne', () => {
  render(<BarChart bars={week} max={10500} tone="activite" summary="Pas" />)
  expect(document.querySelectorAll('[data-bar]')).toHaveLength(2)
  expect(screen.getAllByText('M')).toHaveLength(1)
})

test('zéro pas reste une mesure', () => {
  render(<BarChart bars={[bar('L', 0)]} max={10500} tone="activite" summary="Pas" />)
  expect(document.querySelectorAll('[data-bar]')).toHaveLength(1)
})

test('une valeur extrême reste dans le tracé', () => {
  render(<BarChart bars={[bar('L', 25000)]} max={10500} tone="activite" summary="Pas" />)
  const rect = document.querySelector('[data-bar]')!
  expect(Number(rect.getAttribute('y'))).toBeGreaterThanOrEqual(0)
})

test('le tracé se nomme par son résumé', () => {
  render(<BarChart bars={week} max={10500} tone="activite" summary="Pas" />)
  expect(screen.getByRole('img', { name: 'Pas' })).toBeInTheDocument()
})

test('les lignes de référence sont nommées', () => {
  const nights: Bar[] = [
    { key: 'L', label: 'L', value: 7.5, display: '7 h 30' },
    { key: 'M', label: 'M', value: 5.7, display: '5 h 42' },
  ]
  render(
    <BarChart
      bars={nights}
      max={9}
      references={[
        { value: 7, label: 'objectif 7 h', strong: true },
        { value: 6, label: 'nuit courte' },
      ]}
      tone="sommeil"
      summary="Sommeil"
    />,
  )
  expect(screen.getByText('objectif 7 h')).toBeInTheDocument()
  expect(screen.getByText('nuit courte')).toBeInTheDocument()
  expect(document.querySelectorAll('[data-reference]')).toHaveLength(2)
})

test('sans légende quand le texte voisin nomme déjà la référence', () => {
  render(
    <BarChart
      bars={week}
      max={10500}
      references={[{ value: 8000, label: 'objectif 8 000', strong: true }]}
      tone="activite"
      summary="Pas"
      legend={false}
    />,
  )
  expect(document.querySelectorAll('[data-reference]')).toHaveLength(1)
  expect(screen.queryByText('objectif 8 000')).toBeNull()
})

test('toucher une colonne affiche sa valeur', async () => {
  const user = userEvent.setup()
  render(<BarChart bars={week} max={10500} tone="activite" summary="Pas" />)

  await user.click(screen.getAllByRole('button', { name: /L/ })[0])

  expect(screen.getByRole('status')).toHaveTextContent('7 820 pas')
})

test('le toucher montre la date complète quand elle est donnée', async () => {
  const user = userEvent.setup()
  render(
    <BarChart
      bars={[{ ...bar('L', 7820), detail: 'lundi 23 novembre' }]}
      max={10500}
      tone="activite"
      summary="Pas"
    />,
  )

  await user.click(screen.getByRole('button', { name: /lundi 23 novembre/ }))

  expect(screen.getByRole('status')).toHaveTextContent('lundi 23 novembre : 7 820 pas')
})

test('les valeurs restent lisibles par un lecteur d’écran', () => {
  render(<BarChart bars={week} max={10500} tone="activite" summary="Pas" />)
  const list = screen.getByRole('list', { name: 'Pas' })
  expect(within(list).getByText('L : 7 820 pas')).toBeInTheDocument()
  expect(within(list).getByText('M : pas de mesure')).toBeInTheDocument()
})

test('une colonne atténuée passe en retrait', () => {
  render(<BarChart bars={[{ ...bar('L', 7820), muted: true }, bar('M', 5250)]} max={10500} tone="activite" summary="Pas" />)
  const [first, second] = document.querySelectorAll('[data-bar]')
  expect(first).toHaveAttribute('data-muted', 'true')
  expect(second).not.toHaveAttribute('data-muted')
})

test('un graphique compact garde ses proportions et toute sa largeur sans axe', () => {
  render(<BarChart bars={week} max={10500} tone="activite" summary="Pas" width={160} height={96} />)

  expect(screen.getByRole('img', { name: 'Pas' })).toHaveAttribute('viewBox', '0 0 160 96')
  // Sans graduations, les colonnes occupent toute la largeur : la dernière finit près du bord.
  const last = [...document.querySelectorAll('[data-bar]')].at(-1)!
  const right = Number(last.getAttribute('x')) + Number(last.getAttribute('width'))
  expect(right).toBeGreaterThan(130)
  expect(right).toBeLessThanOrEqual(160)
})

test('une lettre par jour tient sous chaque colonne d’un graphique compact', () => {
  const days = ['M', 'M', 'J', 'V', 'S', 'D', 'L'].map((label, index) => ({ ...bar(label, 6000), key: String(index) }))
  render(<BarChart bars={days} max={10500} tone="activite" summary="Pas" width={168} height={96} />)

  expect(document.querySelectorAll('[data-axis-x]')).toHaveLength(7)
})

test('trente colonnes : l’axe éclaircit ses libellés, la liste les garde tous', () => {
  const month = Array.from({ length: 30 }, (_, index) => bar(String(index + 1), 6000 + index * 100))
  render(<BarChart bars={month} max={10500} tone="activite" summary="Pas sur 30 jours" />)

  expect(document.querySelectorAll('[data-axis-x]').length).toBeLessThanOrEqual(10)
  expect(within(screen.getByRole('list', { name: 'Pas sur 30 jours' })).getAllByRole('listitem')).toHaveLength(30)
})

test('une seule légende : les colonnes pleines et en retrait, puis les lignes de référence', () => {
  const { container } = render(
    <BarChart
      bars={week}
      max={10500}
      tone="proteines"
      summary="Protéines"
      swatches={[{ label: 'cible atteinte' }, { label: 'cible manquée', muted: true }]}
      references={[{ value: 8000, label: 'cible 120 g', strong: true }]}
    />,
  )

  const legends = container.querySelectorAll('.chart__legende')
  expect(legends).toHaveLength(1)
  expect([...legends[0].querySelectorAll('li')].map((item) => item.textContent)).toEqual([
    'cible atteinte',
    'cible manquée',
    'cible 120 g',
  ])
  expect(legends[0].querySelectorAll('.legende-colonne--retrait')).toHaveLength(1)
})
