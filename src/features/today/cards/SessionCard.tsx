import { PrimaryButton, SecondaryButton } from '../../../ui/Button'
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

/** Carte Séance d'un jour d'entraînement (maquette 4:2) : la semaine, les exercices, l'action. */
export function SessionCard({ session, onStart, onOpenDetail, onChoose }: Props) {
  const { action } = session
  return (
    <Card label="Séance" id="carte-seance">
      <CardHeader icon="seance" tone="seance" title="Séance" detail={session.name} onOpen={onOpenDetail} />
      <WeekPills week={session.week} doneCount={session.doneCount} plannedCount={session.plannedCount} />
      {session.exercises.length > 0 && (
        <ul className="exercices">
          {session.exercises.map((exercise, index) => (
            <li key={`${exercise.name}-${index}`} className="exercice">
              <div className="exercice__textes">
                <span className="exercice__nom">{exercise.name}</span>
                <span className="exercice__cible">{exercise.target}</span>
              </div>
              <div className="exercice__charge">
                <strong>{exercise.load}</strong>
                {exercise.note && <span>{exercise.note}</span>}
              </div>
            </li>
          ))}
        </ul>
      )}
      <SessionChoice choices={session.choices} onChoose={onChoose} />
      {action &&
        (action.kind === 'principal' ? (
          <PrimaryButton onClick={onStart}>{action.label}</PrimaryButton>
        ) : (
          <SecondaryButton onClick={onStart}>{action.label}</SecondaryButton>
        ))}
    </Card>
  )
}
