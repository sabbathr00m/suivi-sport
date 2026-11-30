import { SecondaryButton } from '../../../ui/Button'
import { Card, CardHeader } from '../../../ui/Card'
import type { TodayModel } from '../useTodayModel'

type Props = { review: NonNullable<TodayModel['reviewCard']>; onOpen(): void }

/**
 * Le bilan s'établit à l'ouverture de l'onglet Bilan (spec principale, §12) : la carte ne fait
 * que dire ce qu'il y a à y ouvrir.
 */
export function ReviewCard({ review, onOpen }: Props) {
  const text =
    review.kind === 'a-ouvrir'
      ? 'Votre bilan de la semaine vous attend'
      : `${review.count} ${review.count > 1 ? 'propositions' : 'proposition'} à décider`
  return (
    <Card label="Bilan de la semaine" id="carte-bilan">
      <CardHeader icon="bilan" tone="teinte" title="Bilan de la semaine" />
      <p>{text}</p>
      <SecondaryButton onClick={onOpen}>Ouvrir le bilan</SecondaryButton>
    </Card>
  )
}
