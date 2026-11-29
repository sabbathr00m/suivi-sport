import { useId, useState } from 'react'
import { parisDay } from '../../lib/domain/week'
import { formatNumber } from '../../lib/format'
import { ChatPanel } from '../chat/ChatPanel'
import { SetRow } from './SetRow'
import type { ProgramExercise, SessionSet, SetInput } from './types'
import { useSessionLog } from './useSessionLog'

type Props = { date: Date }

/** Chat ouvert depuis la séance : sur un exercice précis, ou en général. */
type ChatTarget = { exerciseId: string | null; title: string }

export function SessionPage({ date }: Props) {
  const { loading, error, reload, day, sets, logSet, retryFailed } = useSessionLog(date)
  const [chat, setChat] = useState<ChatTarget | null>(null)

  if (loading) return <main className="page" aria-busy="true" />

  if (error) {
    return (
      <main className="page">
        <h1>Séance</h1>
        <p role="alert" className="notice notice--error">
          Chargement impossible. Vérifiez le réseau, puis réessayez.
        </p>
        <button type="button" className="button" onClick={reload}>
          Réessayer
        </button>
      </main>
    )
  }

  const header = (title: string) => (
    <div className="row row--between">
      <h1>{title}</h1>
      <button
        type="button"
        className="button button--ghost"
        onClick={() => setChat({ exerciseId: null, title: 'Assistant' })}
      >
        Assistant
      </button>
    </div>
  )

  const chatPanel = chat && (
    <ChatPanel
      key={chat.exerciseId ?? 'assistant'}
      context={{
        kind: 'session',
        day: parisDay(date),
        programDayId: day?.id ?? null,
        sessionName: day?.name ?? null,
        exerciseId: chat.exerciseId,
      }}
      title={chat.title}
      onClose={() => setChat(null)}
    />
  )

  if (!day) {
    return (
      <main className="page">
        {header('Repos')}
        <p className="muted">Pas de séance au programme aujourd’hui. C’est là que le muscle se construit.</p>
        {chatPanel}
      </main>
    )
  }

  const hasFailed = sets.some((set) => set.sync === 'failed')

  return (
    <main className="page">
      {header(day.name)}

      {hasFailed && (
        <div className="notice notice--warn stack">
          <p>Certaines séries n’ont pas pu être enregistrées. Elles restent affichées ici.</p>
          <button type="button" className="button button--ghost" onClick={() => retryFailed()}>
            Renvoyer les séries en attente
          </button>
        </div>
      )}

      {day.exercises.map((exercise) => (
        <ExerciseCard
          key={exercise.exerciseId}
          exercise={exercise}
          sets={sets.filter((set) => set.exerciseId === exercise.exerciseId)}
          onLog={(input) => {
            // Optimiste : on n'attend pas le réseau, l'échec se lit sur la série.
            void logSet(input).catch(() => {})
          }}
          onAsk={() => setChat({ exerciseId: exercise.exerciseId, title: exercise.name })}
        />
      ))}

      {chatPanel}
    </main>
  )
}

function ExerciseCard({
  exercise,
  sets,
  onLog,
  onAsk,
}: {
  exercise: ProgramExercise
  sets: SessionSet[]
  onLog(input: SetInput): void
  onAsk(): void
}) {
  const titleId = useId()
  const unit = exercise.unit === 'seconds' ? ' s' : ''

  return (
    <section className="card stack" aria-labelledby={titleId}>
      <div className="row row--between">
        <h2 id={titleId}>{exercise.name}</h2>
        <span className="tag">
          {exercise.targetSets} × {exercise.targetReps}
          {unit}
          {exercise.note && exercise.unit !== 'seconds' ? ` · ${exercise.note.toLowerCase()}` : ''}
        </span>
      </div>

      {exercise.tracksLoad && (
        <p className="muted">
          {exercise.lastLoad === null
            ? 'Première fois'
            : `Dernière fois : ${formatNumber(exercise.lastLoad)} kg`}
          {exercise.suggestedLoad !== null &&
            ` · Proposé : ${formatNumber(exercise.suggestedLoad)} kg`}
        </p>
      )}

      {sets.length > 0 && (
        <ul className="list">
          {sets.map((set) => (
            <li key={set.key} className="row row--between">
              <span>
                Série {set.setNumber} —{' '}
                {set.loadKg === null ? '' : `${formatNumber(set.loadKg)} kg × `}
                {set.reps}
                {unit}
              </span>
              {set.sync === 'failed' && <span className="tag tag--warn">Non synchronisée</span>}
            </li>
          ))}
        </ul>
      )}

      <SetRow exercise={exercise} onLog={onLog} />

      <button type="button" className="button button--ghost" onClick={onAsk}>
        Demander à l’assistant
      </button>
    </section>
  )
}
