import { SecondaryButton } from '../../../ui/Button'
import { Card, CardHeader } from '../../../ui/Card'
import type { TodayModel } from '../useTodayModel'
import { WeekPills } from './WeekPills'

type Props = {
  session: NonNullable<TodayModel['session']>
  onStart(): void
  onOpenDetail(): void
}

/**
 * Objectif de la semaine atteint : la carte Séance devient « Semaine » (séances faites face à
 * l'objectif, prochaine séance, et une séance en plus possible).
 */
export function WeekCard({ session, onStart, onOpenDetail }: Props) {
  return (
    <Card label="Semaine" id="carte-seance">
      <CardHeader icon="seance" tone="seance" title="Semaine" detail="Entraînement" onOpen={onOpenDetail} />
      <WeekPills week={session.week} doneCount={session.doneCount} plannedCount={session.plannedCount} />
      {session.next && <p className="carte__phrase">{session.next}</p>}
      {session.action && <SecondaryButton onClick={onStart}>{session.action.label}</SecondaryButton>}
    </Card>
  )
}
