import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test, vi } from 'vitest'
import { RoutineChecklist } from '../../../src/features/session/RoutineChecklist'
import { guideFor } from '../../../src/lib/domain/guides'

const warmup = {
  minutes: 5,
  steps: [
    { label: 'Jumping jacks', dose: '1 min', guide: null },
    { label: 'Cercles de hanches', dose: '10 par sens', guide: 'cercles-hanches' },
    { label: 'Série d’approche', dose: '', guide: null },
  ],
}

test('un titre avec la durée, une vraie case par étape, nommée par l’étape et sa dose', () => {
  render(<RoutineChecklist title="Échauffement" routine={warmup} checked={[1]} onToggle={() => {}} onShowGuide={() => {}} />)

  expect(screen.getByRole('heading', { name: 'Échauffement · 5 min' })).toBeInTheDocument()
  expect(screen.getByRole('checkbox', { name: 'Jumping jacks, 1 min' })).not.toBeChecked()
  expect(screen.getByRole('checkbox', { name: 'Cercles de hanches, 10 par sens' })).toBeChecked()
  expect(screen.getByRole('checkbox', { name: 'Série d’approche' })).not.toBeChecked()
})

test('cocher une étape la signale par son rang', async () => {
  const user = userEvent.setup()
  const onToggle = vi.fn()
  render(<RoutineChecklist title="Échauffement" routine={warmup} checked={[]} onToggle={onToggle} onShowGuide={() => {}} />)

  await user.click(screen.getByRole('checkbox', { name: 'Série d’approche' }))

  expect(onToggle).toHaveBeenCalledWith(2)
})

test('« Voir » seulement à côté d’une étape qui a une fiche', async () => {
  const user = userEvent.setup()
  const onShowGuide = vi.fn()
  render(<RoutineChecklist title="Échauffement" routine={warmup} checked={[]} onToggle={() => {}} onShowGuide={onShowGuide} />)

  expect(screen.getAllByRole('button', { name: /^Voir le mouvement/ })).toHaveLength(1)
  await user.click(screen.getByRole('button', { name: 'Voir le mouvement : Cercles de hanches' }))

  expect(onShowGuide).toHaveBeenCalledWith(guideFor('cercles-hanches'))
})

test('dans la carte Séance terminée, le titre est d’un niveau plus bas', () => {
  render(
    <RoutineChecklist title="Retour au calme" level={3} routine={{ ...warmup, minutes: 4 }} checked={[]} onToggle={() => {}} onShowGuide={() => {}} />,
  )

  expect(screen.getByRole('heading', { level: 3, name: 'Retour au calme · 4 min' })).toBeInTheDocument()
})
