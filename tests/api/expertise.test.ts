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
