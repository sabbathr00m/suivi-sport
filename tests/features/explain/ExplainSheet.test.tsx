import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test, vi } from 'vitest'
import { AskCoachContext } from '../../../src/features/chat/askCoachContext'
import { ExplainButton } from '../../../src/features/explain/ExplainButton'
import { ExplainContext } from '../../../src/features/explain/explainContext'
import { ExplainSheet } from '../../../src/features/explain/ExplainSheet'
import { coachDraft, EXPLANATIONS } from '../../../src/features/explain/explanations'

// Explication de chaque chiffre (item 8, 11/12/2026) : le petit « i » et sa feuille.

const NIGHT = 'nuit dernière, 6 h 40 endormi (éveil 12 min, paradoxal 1 h 22, léger 4 h 02, profond 1 h 04)'

test('sans fournisseur (un écran testé seul, hors de l’app), le bouton d’information ne s’affiche pas', () => {
  render(<ExplainButton topic="pas" />)

  expect(screen.queryByRole('button')).not.toBeInTheDocument()
})

test('le bouton d’information nomme le chiffre et transmet le chiffre affiché, ou null sans chiffre', async () => {
  const user = userEvent.setup()
  const explain = vi.fn()
  render(
    <ExplainContext.Provider value={explain}>
      <ExplainButton topic="distance" shown="4,2 km aujourd’hui" />
      <ExplainButton topic="pas" />
    </ExplainContext.Provider>,
  )

  await user.click(screen.getByRole('button', { name: 'Comprendre : Distance' }))
  await user.click(screen.getByRole('button', { name: 'Comprendre : Pas' }))

  expect(explain.mock.calls).toEqual([[{ topic: 'distance', shown: '4,2 km aujourd’hui' }], [{ topic: 'pas', shown: null }]])
})

test('la feuille porte le titre du chiffre, le chiffre en sous-titre avec une majuscule, et les trois parties du texte', () => {
  render(<ExplainSheet topic="phases-sommeil" shown={NIGHT} onClose={vi.fn()} />)

  const sheet = screen.getByRole('dialog', { name: 'Phases du sommeil' })
  expect(within(sheet).getByText(`N${NIGHT.slice(1)}`)).toHaveClass('feuille__sous-titre')
  expect(within(sheet).getAllByRole('heading', { level: 3 }).map((heading) => heading.textContent)).toEqual([
    'Ce que c’est',
    'Comment le lire',
    'Ce qui le fait bouger',
  ])
  const { what, reading, levers } = EXPLANATIONS['phases-sommeil']
  // Testing Library lit les espaces insécables comme des espaces : le texte attendu aussi.
  for (const text of [what, reading, levers]) {
    expect(within(sheet).getByText(text.replaceAll('\u00a0', ' ')).tagName).toBe('P')
  }
})

test('sans chiffre transmis, la feuille n’a pas de sous-titre', () => {
  render(<ExplainSheet topic="recuperation" shown={null} onClose={vi.fn()} />)

  const sheet = screen.getByRole('dialog', { name: 'Récupération' })
  expect(sheet.querySelector('.feuille__sous-titre')).toBeNull()
})

test('à l’ouverture, le focus va à la feuille, pas à « Demander au coach » : le texte se lit d’abord', () => {
  render(
    <AskCoachContext.Provider value={vi.fn()}>
      <ExplainSheet topic="vo2max" shown="41,2 ml/kg/min, +0,8 en 8 semaines" onClose={vi.fn()} />
    </AskCoachContext.Provider>,
  )

  expect(screen.getByRole('dialog', { name: 'Forme cardio (VO2 max)' })).toHaveFocus()
  expect(screen.getByRole('button', { name: 'Demander au coach' })).not.toHaveFocus()
})

test('« Demander au coach » ferme l’explication puis propose la question, chiffre compris, en minuscule après le titre', async () => {
  const user = userEvent.setup()
  const calls: string[] = []
  const onClose = vi.fn(() => calls.push('fermer'))
  const ask = vi.fn((draft: string) => calls.push(draft))
  render(
    <AskCoachContext.Provider value={ask}>
      <ExplainSheet topic="phases-sommeil" shown={NIGHT} onClose={onClose} />
    </AskCoachContext.Provider>,
  )

  await user.click(screen.getByRole('button', { name: 'Demander au coach' }))

  expect(calls).toEqual(['fermer', coachDraft('phases-sommeil', NIGHT)])
  expect(calls[1]).toBe(`Phases du sommeil : ${NIGHT}. Que disent mes phases de sommeil de ma nuit ?`)
})

test('sans accès au coach (hors de l’app), pas de « Demander au coach »', () => {
  render(<ExplainSheet topic="pas" shown={null} onClose={vi.fn()} />)

  expect(screen.getByRole('dialog', { name: 'Pas' })).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Demander au coach' })).not.toBeInTheDocument()
})
