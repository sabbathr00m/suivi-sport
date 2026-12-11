import { BarChart } from '../../../charts/BarChart'
import { STEPS_TARGET } from '../../../lib/domain/health'
import { formatCount } from '../../../lib/format'
import { Card, CardHeader } from '../../../ui/Card'
import { ExplainButton } from '../../explain/ExplainButton'
import type { TodayModel } from '../useTodayModel'

type Props = { steps: TodayModel['steps']; onOpenDetail(): void }

/** Carte Pas : les pas du jour, les 7 derniers jours avec la ligne de l'objectif, la moyenne. */
export function StepsCard({ steps, onOpenDetail }: Props) {
  const measured = steps.bars.flatMap((bar) => (bar.value === null ? [] : [bar.value]))
  const goal = formatCount(STEPS_TARGET)
  // Espace insécable : « objectif 8 000 » passe à la ligne d'un bloc.
  const goalText = `objectif ${goal}`
  const averageText = steps.average === null ? null : `moyenne ${formatCount(steps.average)}`

  return (
    <Card label="Pas" id="carte-pas">
      <CardHeader icon="activite" tone="activite" title="Pas" detail="7 derniers jours" onOpen={onOpenDetail} info={<ExplainButton topic="pas" />} />
      <div className="pas">
        <div className="pas__textes">
          {steps.value === null ? (
            <p className="carte__vide">Aucun pas reçu de la montre depuis hier</p>
          ) : (
            <>
              <p className="carte__chiffre chiffre">{formatCount(steps.value)}</p>
              {/* « pas hier » : la journée en cours n'est pas encore arrivée. L'heure : la journée montrée
                  n'est pas finie en base, et ses pas datent de cet envoi (11/12/2026). Espace insécable
                  après « à » : l'heure ne se sépare pas de lui en fin de ligne. */}
              <p className="texte-secondaire">{steps.asOf === null ? `pas ${steps.when}` : `pas ${steps.when}, à ${steps.asOf}`}</p>
            </>
          )}
          <p className="texte-secondaire">{averageText ? `${averageText} · ${goalText}` : goalText}</p>
        </div>
        {measured.length > 0 && (
          <div className="pas__graphique">
            <BarChart
              bars={steps.bars}
              // Le haut de l'échelle laisse voir la ligne de l'objectif et la plus haute colonne.
              max={Math.max(STEPS_TARGET, ...measured) * 1.1}
              references={[{ value: STEPS_TARGET, label: `objectif ${goal}`, strong: true }]}
              tone="activite"
              summary={`Pas des 7 derniers jours${averageText ? `, ${averageText} par jour` : ''}, objectif ${goal}`}
              width={168}
              height={96}
              legend={false}
            />
          </div>
        )}
      </div>
    </Card>
  )
}
