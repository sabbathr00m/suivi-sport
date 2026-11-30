import { SecondaryButton } from '../../../ui/Button'
import { Card, CardHeader } from '../../../ui/Card'

/** Aucune pesée depuis 7 jours : la carte la propose. */
export function WeighInCard({ onNewMeasurement }: { onNewMeasurement(): void }) {
  return (
    <Card label="Pesée de la semaine" id="carte-pesee">
      <CardHeader icon="corps" tone="corps" title="Pesée de la semaine" />
      <p className="carte__phrase">Poids et tour de taille, une fois par semaine.</p>
      <SecondaryButton onClick={onNewMeasurement}>Nouvelle mesure</SecondaryButton>
    </Card>
  )
}
