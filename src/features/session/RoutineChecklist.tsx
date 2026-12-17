import { useId } from 'react'
import { guideFor, type Guide } from '../../lib/domain/guides'
import type { Routine } from '../../lib/domain/routines'

type Props = {
  /** « Échauffement » ou « Retour au calme » ; la durée s'ajoute : « Échauffement · 5 min ». */
  title: string
  /** Niveau du titre : 2 en carte à part, 3 dans la carte Séance terminée. */
  level?: 2 | 3
  routine: Routine
  /** Rangs des étapes cochées. */
  checked: number[]
  onToggle(index: number): void
  onShowGuide(guide: Guide): void
}

/** Étapes à cocher, chacune avec sa dose et, quand elle a une fiche, « Voir ». */
export function RoutineChecklist({ title, level = 2, routine, checked, onToggle, onShowGuide }: Props) {
  const titleId = useId()
  const Heading = level === 2 ? 'h2' : 'h3'
  return (
    <section className="routine" aria-labelledby={titleId}>
      <Heading id={titleId} className="routine__titre">
        {title} · {routine.minutes} min
      </Heading>
      <ul className="routine__etapes">
        {routine.steps.map((step, index) => {
          const guide = guideFor(step.guide)
          return (
            // Les étapes ne changent pas pendant la séance : leur rang est leur identité.
            <li key={index} className="routine__etape">
              <label className="routine__case">
                <input
                  type="checkbox"
                  checked={checked.includes(index)}
                  aria-label={step.dose ? `${step.label}, ${step.dose}` : step.label}
                  onChange={() => onToggle(index)}
                />
                <span className="routine__texte">
                  <span>{step.label}</span>
                  {step.dose && <span className="texte-secondaire">{step.dose}</span>}
                </span>
              </label>
              {guide && (
                <button
                  type="button"
                  className="btn-lien routine__voir"
                  aria-label={`Voir le mouvement : ${step.label}`}
                  onClick={() => onShowGuide(guide)}
                >
                  Voir
                </button>
              )}
            </li>
          )
        })}
      </ul>
    </section>
  )
}
