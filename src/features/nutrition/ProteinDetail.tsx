import { useId, useState, type FormEvent } from 'react'
import { BarChart, type Bar } from '../../charts/BarChart'
import { Ring } from '../../charts/Ring'
import { PROTEIN_FLOOR_G } from '../../lib/domain/protein'
import { isoWeekday } from '../../lib/domain/week'
import { formatDayMonth, formatNumber, parseDecimal, weekdayName } from '../../lib/format'
import { DetailLayout } from '../browse/DetailLayout'
import { LinkButton, PrimaryButton, SecondaryButton } from '../../ui/Button'
import { Icon } from '../../ui/Icon'
import { Skeleton } from '../../ui/Skeleton'
import { TextField } from '../../ui/TextField'
import { WEEKDAY_LETTERS } from '../../ui/weekdays'
import { MealPhotoSheet } from './MealPhotoSheet'
import type { Meal } from './nutritionApi'
import { QuickMealsSheet } from './QuickMealsSheet'
import { useNutritionDay } from './useNutritionDay'

type Props = { date: Date; backLabel?: string; onBack(): void }

const grams = (value: number) => `${formatNumber(value)} g`

function daysAtTarget(count: number): string {
  if (count === 0) return 'aucun jour à la cible'
  return count === 1 ? '1 jour à la cible' : `${count} jours à la cible`
}

/** Détail Protéines (conception, §8.4 ; maquette 13:571), ouvert aussi depuis la carte d'Aujourd'hui. */
export function ProteinDetail({ date, backLabel = 'Parcourir', onBack }: Props) {
  const nutrition = useNutritionDay(date)
  const [freeGrams, setFreeGrams] = useState('')
  const [inputError, setInputError] = useState<string | null>(null)
  const [announcement, setAnnouncement] = useState('')
  const [editingMeals, setEditingMeals] = useState(false)
  const [photoOpen, setPhotoOpen] = useState(false)
  const mealsId = useId()
  const otherId = useId()
  const entriesId = useId()
  const weekId = useId()

  const { target, total, met, week } = nutrition

  /** Seul un ajout accepté s'annonce : avant la lecture de la journée, rien n'est ajouté. */
  function add(meal: Meal): boolean {
    const added = nutrition.addMeal(meal)
    if (added) setAnnouncement(`${meal.label} ajouté : ${grams(meal.grams)}`)
    return added
  }

  function handleFreeSubmit(event: FormEvent) {
    event.preventDefault()
    const value = parseDecimal(freeGrams)
    if (!(value > 0)) {
      setInputError('Indiquez un nombre de grammes supérieur à 0.')
      return
    }
    setInputError(null)
    if (add({ label: 'Autre repas', grams: value })) setFreeGrams('')
  }

  const bars: Bar[] = week.map((day) => ({
    key: day.day,
    label: WEEKDAY_LETTERS[isoWeekday(day.day) - 1],
    value: day.grams,
    // Les jours sous la cible passent en retrait : l'histoire, ce sont les jours atteints.
    muted: !day.met,
    display: day.grams === null ? 'pas de saisie' : `${grams(day.grams)}${day.met ? ', cible atteinte' : ''}`,
    detail: `${weekdayName(day.day)} ${formatDayMonth(day.day)}`,
  }))
  const metDays = week.filter((day) => day.met).length
  const top = Math.max(target, ...week.map((day) => day.grams ?? 0))

  return (
    <DetailLayout backLabel={backLabel} onBack={onBack} icon="proteines" tone="proteines" title="Protéines">
      {nutrition.loading ? (
        <div className="carte" aria-busy="true">
          <Skeleton lines={3} />
        </div>
      ) : nutrition.loadFailed ? (
        // Sans la journée ni la cible réelles, toute saisie écraserait ce qui est en base.
        <div className="carte detail__vide">
          <p role="alert">Chargement impossible. Vérifiez le réseau, puis réessayez.</p>
          <SecondaryButton onClick={nutrition.retry}>Réessayer</SecondaryButton>
        </div>
      ) : (
        <>
          <section className="carte proteines-jour" aria-label="Protéines du jour">
            <Ring
              value={total}
              target={target}
              floor={PROTEIN_FLOOR_G}
              tone="proteines"
              size={112}
              label={`${formatNumber(total)} g sur ${formatNumber(target)} g, plancher ${PROTEIN_FLOOR_G} g`}
            />
            <div className="proteines-jour__chiffres" aria-hidden="true">
              <p className="proteines-jour__total">
                <span className="carte__chiffre">{formatNumber(total)}</span>
                <span className="proteines-jour__cible">{`g sur ${formatNumber(target)}`}</span>
              </p>
              <p className="proteines-jour__reste">{met ? 'Cible atteinte' : `Encore ${grams(target - total)}`}</p>
              <p className="proteines-jour__plancher">
                <span className="proteines-jour__point" />
                {`plancher de ${grams(PROTEIN_FLOOR_G)}`}
              </p>
            </div>
          </section>

          {nutrition.deviation && <p className="etiquette-ecart">Écart déclaré pour aujourd’hui</p>}
          {nutrition.saveFailed && (
            <p role="alert" className="message-erreur">
              Le dernier changement n’a pas été enregistré. Il reste affiché ; refaites une saisie quand le réseau revient.
            </p>
          )}
          <p role="status" className="visually-hidden">
            {announcement}
          </p>

          <section aria-labelledby={mealsId} className="section-detail">
            <div className="section-detail__entete">
              <h2 id={mealsId}>Repas récurrents</h2>
              <LinkButton aria-label="Modifier les repas récurrents" onClick={() => setEditingMeals(true)}>
                Modifier
              </LinkButton>
            </div>
            {nutrition.quickMeals.length > 0 ? (
              <ul className="repas-recurrents">
                {nutrition.quickMeals.map((meal, index) => (
                  <li key={`${meal.label}-${index}`}>
                    <button
                      type="button"
                      className="repas-recurrents__bouton"
                      aria-label={`${meal.label}, ${formatNumber(meal.grams)} g`}
                      onClick={() => add(meal)}
                    >
                      <span className="repas-recurrents__nom">{meal.label}</span>
                      <strong className="repas-recurrents__grammes">{grams(meal.grams)}</strong>
                      <span className="repas-recurrents__plus">
                        <Icon name="plus" size={16} />
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <div className="carte">
                <p className="carte__vide">Créez vos repas récurrents pour ajouter vos protéines d’un geste.</p>
                <SecondaryButton onClick={() => setEditingMeals(true)}>Créer mes repas récurrents</SecondaryButton>
              </div>
            )}
          </section>

          <form className="carte autre-repas" aria-labelledby={otherId} onSubmit={handleFreeSubmit} noValidate>
            <h2 id={otherId} className="carte__titre-seul">
              Autre repas
            </h2>
            <div className="autre-repas__ligne">
              <TextField
                label="Protéines du repas (g)"
                hideLabel
                placeholder="Protéines du repas"
                unit="g"
                value={freeGrams}
                onChange={setFreeGrams}
              />
              <PrimaryButton type="submit" className="autre-repas__ajouter">
                Ajouter
              </PrimaryButton>
            </div>
            {inputError && (
              <p role="alert" className="message-erreur">
                {inputError}
              </p>
            )}
            {/* Un plat composé : l'IA estime ses protéines d'après une photo, Brayan confirme. */}
            <SecondaryButton onClick={() => setPhotoOpen(true)}>Photo d’un repas</SecondaryButton>
          </form>

          {nutrition.entries.length > 0 && (
            <section className="carte" aria-labelledby={entriesId}>
              <div className="carte__entete">
                <h2 id={entriesId} className="carte__titre-seul">
                  Saisies du jour
                </h2>
                <span className="texte-secondaire">{grams(total)}</span>
              </div>
              <ul className="saisies">
                {nutrition.entries.map((entry, index) => (
                  <li key={index} className="saisies__ligne">
                    <span className="saisies__nom">{entry.label}</span>
                    <strong className="saisies__grammes">{grams(entry.grams)}</strong>
                    <LinkButton
                      aria-label={`Retirer ${entry.label}, ${formatNumber(entry.grams)} g`}
                      onClick={() => {
                        if (nutrition.removeEntry(index)) setAnnouncement(`${entry.label} retiré : ${grams(entry.grams)}`)
                      }}
                    >
                      Retirer
                    </LinkButton>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <section className="carte" aria-labelledby={weekId}>
            <div className="carte__entete">
              <h2 id={weekId} className="carte__titre-seul">
                7 derniers jours
              </h2>
              <span className="texte-secondaire">{daysAtTarget(metDays)}</span>
            </div>
            {week.every((day) => day.grams === null) ? (
              <p className="carte__vide">Vos protéines des 7 derniers jours apparaîtront ici.</p>
            ) : (
              <BarChart
                bars={bars}
                max={Math.ceil(top / 20) * 20}
                swatches={[{ label: 'cible atteinte' }, { label: 'cible manquée', muted: true }]}
                references={[
                  { value: target, label: `cible ${grams(target)}`, strong: true },
                  { value: PROTEIN_FLOOR_G, label: `plancher ${grams(PROTEIN_FLOOR_G)}` },
                ]}
                tone="proteines"
                summary={`Protéines des 7 derniers jours : ${daysAtTarget(metDays)} de ${formatNumber(target)} g`}
              />
            )}
          </section>

          {!nutrition.deviation && (
            <SecondaryButton onClick={nutrition.declareDeviation}>Déclarer un écart aujourd’hui</SecondaryButton>
          )}
        </>
      )}

      {editingMeals && (
        <QuickMealsSheet meals={nutrition.quickMeals} onChange={nutrition.saveQuickMeals} onClose={() => setEditingMeals(false)} />
      )}
      {photoOpen && <MealPhotoSheet onAdd={add} onClose={() => setPhotoOpen(false)} />}
    </DetailLayout>
  )
}
