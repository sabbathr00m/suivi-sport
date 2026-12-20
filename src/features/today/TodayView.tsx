import type { ReactNode } from 'react'
import type { Detail } from '../../navigation/routes'
import { LinkButton } from '../../ui/Button'
import { Chip } from '../../ui/Chip'
import { Icon } from '../../ui/Icon'
import { TabHeader } from '../../ui/TabHeader'
import type { Meal } from '../nutrition/nutritionApi'
import { ProteinCard } from './cards/ProteinCard'
import { RecoveryCard } from './cards/RecoveryCard'
import { ReviewCard } from './cards/ReviewCard'
import { SessionCard } from './cards/SessionCard'
import { SleepCard } from './cards/SleepCard'
import { StartChecklist } from './cards/StartChecklist'
import { StepsCard } from './cards/StepsCard'
import { WeekCard } from './cards/WeekCard'
import { WeighInCard } from './cards/WeighInCard'
import type { TodayModel } from './useTodayModel'

export type TodayActions = {
  startSession(): void
  chooseSession(programDayId: string): void
  addMeal(meal: Meal): void
  /** Saisie libre et détail des protéines. */
  openProtein(): void
  openQuickMeals(): void
  /** Photo d'un repas, estimée par l'IA, confirmée avant l'ajout. */
  openMealPhoto(): void
  openDetail(detail: Detail): void
  openBilan(): void
  newMeasurement(): void
  openAssistant(): void
  openProfile(): void
  retry(): void
  /** Renvoie les séries pas encore en base. */
  retryPending(): void
}

type Props = { model: TodayModel; actions: TodayActions }

const RECOVERY_TONE = { bonne: 'bon', 'moins-bonne': 'attention', inconnue: 'teinte' } as const

/** Amène une carte en vue quand on touche sa pastille. */
function scrollToCard(id: string) {
  const reduced = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
  document.getElementById(id)?.scrollIntoView?.({ behavior: reduced ? 'auto' : 'smooth', block: 'start' })
}

/** Onglet Aujourd'hui (conception, §8.2) : pastilles, titre-phrase, puis les cartes du jour. */
export function TodayView({ model, actions }: Props) {
  const { session, chips } = model
  const trainingDay = session?.card === 'seance'

  const sessionCard =
    session &&
    (trainingDay ? (
      <SessionCard
        key="seance"
        session={session}
        onStart={actions.startSession}
        onOpenDetail={() => actions.openDetail('entrainement')}
        onChoose={actions.chooseSession}
      />
    ) : (
      <WeekCard
        key="seance"
        session={session}
        onStart={actions.startSession}
        onOpenDetail={() => actions.openDetail('entrainement')}
        onChoose={actions.chooseSession}
      />
    ))
  const protein = (
    <ProteinCard
      key="proteines"
      protein={model.protein}
      onAddMeal={actions.addMeal}
      onOther={actions.openProtein}
      onPhoto={actions.openMealPhoto}
      onCreateQuickMeals={actions.openQuickMeals}
      onOpenDetail={actions.openProtein}
    />
  )
  const sleep = <SleepCard key="sommeil" sleep={model.sleep} onOpenDetail={() => actions.openDetail('sommeil')} />
  const recovery = <RecoveryCard key="recuperation" recovery={model.recovery} />
  const steps = <StepsCard key="pas" steps={model.steps} onOpenDetail={() => actions.openDetail('activite')} />
  // Pesée et bilan viennent juste après la première carte.
  const reminders: ReactNode[] = [
    model.weighInDue && <WeighInCard key="pesee" kind={model.weighInKind} onNewMeasurement={actions.newMeasurement} />,
    model.reviewCard && <ReviewCard key="bilan" review={model.reviewCard} onOpen={actions.openBilan} />,
  ]

  const cards: ReactNode[] = trainingDay
    ? [sessionCard, ...reminders, protein, sleep, recovery, steps]
    : [protein, ...reminders, sleep, recovery, sessionCard, steps]

  // La pastille Séance mène à la carte de séance, ou à « Pour bien démarrer » au premier lancement.
  const sessionTarget = session ? 'carte-seance' : 'carte-demarrer'

  return (
    <div className="ecran__contenu aujourdhui">
      <TabHeader dateLabel={model.dateLabel} onAssistant={actions.openAssistant} onProfile={actions.openProfile} />
      <div className="pastilles">
        <Chip icon="seance" tone="seance" label="Séance" value={chips.seance} onClick={() => scrollToCard(sessionTarget)} />
        <Chip
          icon="proteines"
          tone="proteines"
          label="Protéines"
          value={chips.proteines}
          onClick={() => scrollToCard('carte-proteines')}
        />
        <Chip icon="sommeil" tone="sommeil" label="Sommeil" value={chips.sommeil} onClick={() => scrollToCard('carte-sommeil')} />
        <Chip
          icon="recuperation"
          tone={RECOVERY_TONE[model.recovery.state]}
          label="Récupération"
          value={chips.recuperation}
          onClick={() => scrollToCard('carte-recuperation')}
        />
        <Chip
          icon="activite"
          tone="activite"
          // La montre n'a pas encore envoyé la journée : ce sont les pas d'hier, et la pastille le dit.
          label={model.steps.when === 'hier' ? 'Pas hier' : 'Pas'}
          value={chips.pas}
          onClick={() => scrollToCard('carte-pas')}
        />
      </div>
      <div className="titre-phrase">
        <h1>{model.headline.title}</h1>
        <p>{model.headline.subtitle}</p>
      </div>
      {model.incomplete && (
        <div role="alert" className="avis">
          <span>Une partie des données n’a pas pu être lue.</span>
          <LinkButton onClick={actions.retry}>Réessayer</LinkButton>
        </div>
      )}
      {model.pendingSets > 0 && (
        // Une série pas encore en base se voit ici aussi, pas seulement dans le mode séance.
        <div role="status" className="avis">
          <span>
            <Icon name="attention" size={16} />{' '}
            {`${model.pendingSets} ${model.pendingSets > 1 ? 'séries en attente' : 'série en attente'} d’envoi`}
          </span>
          <LinkButton onClick={actions.retryPending}>Renvoyer</LinkButton>
        </div>
      )}
      {model.startSteps && (
        <StartChecklist
          steps={model.startSteps}
          sessionHint={model.nextSessionHint}
          onStep={(id) => {
            if (id === 'repas') actions.openQuickMeals()
            else if (id === 'pesee') actions.newMeasurement()
            else if (trainingDay) actions.startSession()
            // L'objectif de la semaine atteint : la carte Semaine propose une séance en plus.
            else if (session) scrollToCard('carte-seance')
            else actions.openDetail('entrainement')
          }}
        />
      )}
      {cards}
      <p className="ligne-montre">{model.syncLine}</p>
    </div>
  )
}
