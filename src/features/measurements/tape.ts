import type { Measurement } from './measurementsApi'

/** Tour de taille et mensurations d'une saisie, sans le poids (vide : null). */
export type Tape = Pick<Measurement, 'waistCm' | 'armCm' | 'thighCm' | 'chestCm'>

/**
 * La ligne d'un jour après une saisie de mensurations (11/12/2026) : la saisie remplace les quatre
 * valeurs du jour, même laissées vides, comme avant ; le poids d'une ancienne pesée hebdomadaire
 * du même jour reste. Sert à la lecture (measurements + tape_measurements) et à l'affichage
 * optimiste d'une saisie ; hors de measurementsApi, que les tests simulent.
 */
export function overlayTape(day: string, known: Measurement | undefined, tape: Tape): Measurement {
  return {
    measuredOn: day,
    weightKg: known?.weightKg ?? null,
    waistCm: tape.waistCm,
    armCm: tape.armCm,
    thighCm: tape.thighCm,
    chestCm: tape.chestCm,
  }
}
