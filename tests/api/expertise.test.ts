// @vitest-environment node
import { expect, test } from 'vitest'
import { COACH_SHEET } from '../../api/_lib/expertise'

// Deux pesées par jour (11/12/2026) : la fiche du coach dit la règle que l'app applique.
test('la fiche du coach donne la règle des deux pesées par jour', () => {
  expect(COACH_SHEET).toContain(
    'La référence est le poids du matin (la première pesée de la balance avant midi, ou la dernière saisie à la main de la matinée)',
  )
  expect(COACH_SHEET).toContain('la tendance se lit sur la moyenne glissante de 7 jours des poids du matin, sur 3 semaines')
  expect(COACH_SHEET).toContain('Le poids du soir n’est là que pour information')
  expect(COACH_SHEET).not.toContain('Pesée une fois par semaine')
})

// Programme maison (lot 2, 17/12/2026) : un seul haltère réglable, des fourchettes de répétitions.
test('la fiche du coach donne la double progression et les vraies charges de l’haltère', () => {
  expect(COACH_SHEET).toContain('double progression')
  expect(COACH_SHEET).toContain('au haut de la fourchette')
  expect(COACH_SHEET).toContain('seules ses charges possibles existent')
  expect(COACH_SHEET).toContain('90 secondes entre les séries des deux premiers exercices de la séance, 60 secondes ensuite')
  expect(COACH_SHEET).not.toContain('+2,5 kg dès qu’une séance est validée')
  expect(COACH_SHEET).not.toContain('en salle')
})

test('la fiche du coach dit quoi faire au maximum de l’haltère, et au poids du corps', () => {
  expect(COACH_SHEET).toContain('descente en 4 secondes et pause de 2 secondes au point le plus dur')
  expect(COACH_SHEET).toContain('Une variante plus dure, sur une jambe ou sur un bras, ne vient qu’après les trois premiers mois')
  expect(COACH_SHEET).toContain('le bilan reçoit le signal « Haltère au maximum » et peut relever le haut de la fourchette (30 répétitions au plus)')
  expect(COACH_SHEET).toContain('seulement là où le catalogue en a une')
  expect(COACH_SHEET).toContain('à la charge la plus lourde de l’haltère, déjà validée, c’est la descente lente qui fait baisser les répétitions')
  expect(COACH_SHEET).toContain('on garde la charge et la cible, sans série de plus')
  expect(COACH_SHEET).toMatch(/[Aa]u poids du corps, au haut de la fourchette : la variante « Plus dur » de la fiche/)
  expect(COACH_SHEET).toContain('finir sous le bas de la fourchette est normal')
})

test('la fiche du coach dit de ménager les articulations : ni saut ni course', () => {
  expect(COACH_SHEET).toContain('Articulations : Brayan veut les ménager. Dans vos conseils, ni saut, ni course, ni pliométrie')
  expect(COACH_SHEET).toContain('L’échauffement du programme est sans saut (marche sur place, genoux hauts)')
})

test('la fiche du coach dit la stagnation de la double progression', () => {
  expect(COACH_SHEET).toContain(
    'Stagnation : trois séances de suite à la même charge, sans valider et sans gagner de répétitions au total',
  )
})
