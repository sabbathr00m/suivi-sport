import { Ring } from '../../../charts/Ring'
import { formatNumber } from '../../../lib/format'
import { SecondaryButton } from '../../../ui/Button'
import { Card, CardHeader } from '../../../ui/Card'
import { Icon } from '../../../ui/Icon'
import { ExplainButton } from '../../explain/ExplainButton'
import type { Meal } from '../../nutrition/nutritionApi'
import type { TodayModel } from '../useTodayModel'

const DASH = '—'

type Props = {
  protein: TodayModel['protein']
  onAddMeal(meal: Meal): void
  onOther(): void
  /** Photo d'un repas : l'IA estime ses protéines, Brayan confirme avant l'ajout. */
  onPhoto(): void
  onCreateQuickMeals(): void
  onOpenDetail(): void
}

/**
 * Carte Protéines : l'anneau vers la cible, les repas récurrents à ajouter d'un geste. Tant que la
 * journée n'est pas lue, ses ajouts sont grisés : ils seraient refusés sans rien dire.
 */
export function ProteinCard({ protein, onAddMeal, onOther, onPhoto, onCreateQuickMeals, onOpenDetail }: Props) {
  const { total, target, floor, quickMeals, loaded } = protein
  return (
    <Card label="Protéines" id="carte-proteines">
      <CardHeader
        icon="proteines"
        tone="proteines"
        title="Protéines"
        detail="Aujourd’hui"
        onOpen={onOpenDetail}
        info={<ExplainButton topic="proteines-jour" />}
      />
      <div className="proteines">
        {/* Journée pas encore lue (après minuit, hors réseau) : ni total ni cible connus, l'anneau
            reste vide et ne dit rien d'atteint. */}
        <Ring
          value={total}
          target={target}
          floor={floor}
          tone="proteines"
          size={104}
          label={loaded ? `${formatNumber(total)} g sur ${formatNumber(target)} g, plancher ${floor} g` : 'Protéines du jour pas encore lues'}
        >
          <strong className="proteines__total">{loaded ? `${formatNumber(total)} g` : DASH}</strong>
          {loaded && <span className="proteines__cible">sur {formatNumber(target)}</span>}
        </Ring>
        {quickMeals.length > 0 ? (
          <ul className="repas">
            {quickMeals.map((meal, index) => (
              <li key={`${meal.label}-${index}`}>
                <button
                  type="button"
                  className="repas__bouton"
                  aria-label={`${meal.label}, ${formatNumber(meal.grams)} g`}
                  disabled={!loaded}
                  onClick={() => onAddMeal(meal)}
                >
                  <span className="repas__nom">{meal.label}</span>
                  <strong className="repas__grammes">{formatNumber(meal.grams)} g</strong>
                </button>
              </li>
            ))}
            <li>
              <button type="button" className="repas__bouton" aria-label="Autre repas" onClick={onOther}>
                <span className="repas__nom">Autre</span>
                <Icon name="plus" size={18} />
              </button>
            </li>
            <li>
              <button type="button" className="repas__bouton" aria-label="Photo d’un repas" disabled={!loaded} onClick={onPhoto}>
                <span className="repas__nom">Photo</span>
                <Icon name="etincelle" size={18} />
              </button>
            </li>
          </ul>
        ) : (
          <p className="carte__vide">Créez vos repas récurrents pour ajouter vos protéines d’un geste</p>
        )}
      </div>
      {quickMeals.length === 0 && (
        <>
          <SecondaryButton disabled={!loaded} onClick={onCreateQuickMeals}>
            Créer mes repas récurrents
          </SecondaryButton>
          <SecondaryButton disabled={!loaded} onClick={onPhoto}>
            Photo d’un repas
          </SecondaryButton>
        </>
      )}
      {protein.saveFailed && (
        // Un repas ajouté hors réseau : l'anneau l'a compté, la carte dit qu'il n'est pas en base.
        <p role="alert" className="message-erreur">
          Le dernier changement n’a pas été enregistré. Il reste affiché ; refaites une saisie quand le réseau revient.
        </p>
      )}
      <p className="carte__phrase">
        {loaded ? `${protein.remaining} Le point marque le plancher de ${floor} g.` : protein.remaining}
      </p>
    </Card>
  )
}
