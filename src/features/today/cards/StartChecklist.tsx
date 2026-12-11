import type { Category } from '../../../ui/categories'
import { Card } from '../../../ui/Card'
import { Icon, type IconName } from '../../../ui/Icon'
import { IconBadge } from '../../../ui/IconBadge'
import type { TodayModel } from '../useTodayModel'

type StepId = NonNullable<TodayModel['startSteps']>[number]['id']

const STEPS: Record<StepId, { title: string; hint: string; icon: IconName; tone: Category }> = {
  repas: {
    title: 'Créez vos repas récurrents',
    hint: 'Ajoutez ensuite vos protéines d’un geste',
    icon: 'proteines',
    tone: 'proteines',
  },
  pesee: {
    title: 'Faire votre première pesée',
    hint: 'Le poids par la balance ou à la main, le tour de taille chaque semaine',
    icon: 'corps',
    tone: 'corps',
  },
  seance: { title: 'Faire votre première séance', hint: '', icon: 'seance', tone: 'seance' },
}

type Props = {
  steps: NonNullable<TodayModel['startSteps']>
  sessionHint: string | null
  onStep(id: StepId): void
}

/** « Pour bien démarrer » (maquette 12:465) : trois étapes cochées toutes seules, puis la carte s'en va. */
export function StartChecklist({ steps, sessionHint, onStep }: Props) {
  const done = steps.filter((step) => step.done).length
  return (
    <Card label="Pour bien démarrer" id="carte-demarrer">
      <div className="carte__entete">
        <div className="carte__titre">
          <IconBadge icon="etincelle" tone="teinte" />
          <h2>Pour bien démarrer</h2>
        </div>
        <span className="carte__detail">
          {done} sur {steps.length}
        </span>
      </div>
      <div className="demarrer__barre" aria-hidden="true">
        {steps.map((step) => (
          <span key={step.id} className={step.done ? 'demarrer__segment demarrer__segment--fait' : 'demarrer__segment'} />
        ))}
      </div>
      <ul className="demarrer__etapes">
        {steps.map((step) => {
          const { title, icon, tone } = STEPS[step.id]
          const hint = step.id === 'seance' ? (sessionHint ?? '') : STEPS[step.id].hint
          return (
            <li key={step.id}>
              <button type="button" className="demarrer__etape" onClick={() => onStep(step.id)}>
                <span className={step.done ? 'demarrer__case demarrer__case--faite' : 'demarrer__case'} aria-hidden="true">
                  {step.done && <Icon name="coche" size={14} />}
                </span>
                <span className="demarrer__textes">
                  <span className="demarrer__titre">{title}</span>
                  {hint && <span className="demarrer__aide">{hint}</span>}
                  {step.done && <span className="visually-hidden">, fait</span>}
                </span>
                <IconBadge icon={icon} tone={tone} size={28} />
                <Icon name="chevron" size={16} />
              </button>
            </li>
          )
        })}
      </ul>
    </Card>
  )
}
