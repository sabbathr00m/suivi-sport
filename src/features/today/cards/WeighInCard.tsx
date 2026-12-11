import type { WeeklyMeasure } from '../../../lib/domain/today'
import { SecondaryButton } from '../../../ui/Button'
import { Card, CardHeader } from '../../../ui/Card'

const TEXTS: Record<WeeklyMeasure, { title: string; phrase: string }> = {
  pesee: { title: 'Pesée de la semaine', phrase: 'Poids et tour de taille, une fois par semaine.' },
  'tour-de-taille': {
    title: 'Tour de taille de la semaine',
    phrase: 'Le poids arrive d’Apple Santé ; reste le tour de taille, une fois par semaine.',
  },
}

/**
 * Rien de mesuré depuis 7 jours : la carte propose la pesée, ou le tour de taille seul quand la
 * balance envoie déjà le poids par Apple Santé (11/12/2026).
 */
export function WeighInCard({ kind, onNewMeasurement }: { kind: WeeklyMeasure; onNewMeasurement(): void }) {
  const { title, phrase } = TEXTS[kind]
  return (
    <Card label={title} id="carte-pesee">
      <CardHeader icon="corps" tone="corps" title={title} />
      <p className="carte__phrase">{phrase}</p>
      <SecondaryButton onClick={onNewMeasurement}>Nouvelle mesure</SecondaryButton>
    </Card>
  )
}
