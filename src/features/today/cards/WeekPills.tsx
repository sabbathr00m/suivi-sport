import { WEEK_STATE_LABEL, WEEKDAY_NAMES } from '../../../ui/weekdays'
import { ExplainButton } from '../../explain/ExplainButton'
import type { WeekDayState } from '../useTodayModel'

type Props = {
  week: { weekday: number; letter: string; state: WeekDayState }[]
  doneCount: number
  plannedCount: number
}

/** « Cette semaine » : un rond par jour, coché les jours de séance, et les séances faites face à l'objectif. */
export function WeekPills({ week, doneCount, plannedCount }: Props) {
  return (
    <div className="semaine">
      {/* Un seul élément avec son « i », placé en haut à gauche de la grille ; un bouton seul irait
          sur une troisième ligne. Le coach reçoit déjà les séances : pas de chiffre transmis. */}
      <span className="titre-info">
        <span className="semaine__libelle">Cette semaine</span>
        <ExplainButton topic="seances-semaine" />
      </span>
      <ul className="semaine__jours">
        {week.map((day) => (
          <li
            key={day.weekday}
            className={`semaine__jour semaine__jour--${day.state}`}
            aria-label={`${WEEKDAY_NAMES[day.weekday - 1]}, ${WEEK_STATE_LABEL[day.state]}`}
          >
            <span aria-hidden="true">{day.letter}</span>
          </li>
        ))}
      </ul>
      <strong className="semaine__compte">
        {doneCount} sur {plannedCount}
      </strong>
    </div>
  )
}
