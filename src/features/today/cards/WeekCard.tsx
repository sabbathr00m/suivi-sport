import { SecondaryButton } from '../../../ui/Button'
import { Card, CardHeader } from '../../../ui/Card'
import type { TodayModel } from '../useTodayModel'
import { SessionChoice } from './SessionChoice'
import { WeekPills } from './WeekPills'

type Props = {
  session: NonNullable<TodayModel['session']>
  onStart(): void
  onOpenDetail(): void
  onChoose(programDayId: string): void
}

/**
 * Objectif de la semaine atteint : la carte Séance devient « Semaine » (séances faites face à
 * l'objectif, prochaine séance, et une séance en plus possible).
 */
export function WeekCard({ session, onStart, onOpenDetail, onChoose }: Props) {
  return (
    <Card label="Semaine" id="carte-seance">
      <CardHeader icon="seance" tone="seance" title="Semaine" detail="Entraînement" onOpen={onOpenDetail} />
      <WeekPills week={session.week} doneCount={session.doneCount} plannedCount={session.plannedCount} />
      {session.next && <p className="carte__phrase">{session.next}</p>}
      <SessionChoice choices={session.choices} onChoose={onChoose} />
      {session.action && <SecondaryButton onClick={onStart}>{session.action.label}</SecondaryButton>}
    </Card>
  )
}
