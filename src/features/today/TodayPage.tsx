import { useState } from 'react'
import { parisDay } from '../../lib/domain/week'
import { formatDayLong } from '../../lib/format'
import type { Detail } from '../../navigation/routes'
import { useRefreshOnReturn } from '../../navigation/useRefreshOnReturn'
import { Skeleton } from '../../ui/Skeleton'
import { TabHeader } from '../../ui/TabHeader'
import type { ChatContext } from '../chat/types'
import { NewMeasurementSheet } from '../measurements/NewMeasurementSheet'
import { MealPhotoSheet } from '../nutrition/MealPhotoSheet'
import { QuickMealsSheet } from '../nutrition/QuickMealsSheet'
import { TodayView } from './TodayView'
import { useTodayModel } from './useTodayModel'

export type TodayNav = {
  startSession(): void
  openDetail(detail: Detail): void
  openBilan(): void
  /** Ouvre l'assistant avec le contexte de la journée (le contexte « séance », sans exercice). */
  openAssistant(context: ChatContext): void
  openProfile(): void
}

type Props = {
  date: Date
  nav: TodayNav
  /** Faux sous un détail ou un autre onglet ; au retour, la journée se relit. */
  visible?: boolean
}

/** Onglet Aujourd'hui : le premier chargement montre la forme du contenu, jamais une page blanche. */
export function TodayPage({ date, nav, visible = true }: Props) {
  const { model, retry, addMeal, programDay, quickMeals, saveQuickMeals, saveMeasurement, retryPending, chooseSession } =
    useTodayModel(date, visible)
  const [sheet, setSheet] = useState<'mesure' | 'repas' | 'photo' | null>(null)
  // Cachée (un détail, un autre onglet, le mode séance), la page reste montée : sa feuille se ferme,
  // sinon elle laisserait figée la page affichée à sa place.
  if (!visible && sheet !== null) setSheet(null)
  const day = parisDay(date)
  useRefreshOnReturn(visible, retry)

  const openAssistant = () =>
    nav.openAssistant({
      kind: 'session',
      day,
      programDayId: programDay?.id ?? null,
      sessionName: programDay?.name ?? null,
      exerciseId: null,
    })

  if (!model) {
    return (
      <div className="ecran__contenu aujourdhui" aria-busy="true">
        <TabHeader dateLabel={formatDayLong(day)} onAssistant={openAssistant} onProfile={nav.openProfile} />
        <p className="visually-hidden" role="status">
          Chargement de la journée…
        </p>
        <div className="carte">
          <Skeleton lines={2} />
        </div>
        <div className="carte">
          <Skeleton lines={4} />
        </div>
        <div className="carte">
          <Skeleton lines={3} />
        </div>
      </div>
    )
  }

  return (
    <>
      <TodayView
        model={model}
        actions={{
          startSession: nav.startSession,
          chooseSession,
          addMeal,
          openProtein: () => nav.openDetail('proteines'),
          openQuickMeals: () => setSheet('repas'),
          openMealPhoto: () => setSheet('photo'),
          openDetail: nav.openDetail,
          openBilan: nav.openBilan,
          newMeasurement: () => setSheet('mesure'),
          openAssistant,
          openProfile: nav.openProfile,
          retry,
          retryPending: () => void retryPending(),
        }}
      />
      {sheet === 'mesure' && <NewMeasurementSheet date={date} onSave={saveMeasurement} onClose={() => setSheet(null)} />}
      {sheet === 'repas' && <QuickMealsSheet meals={quickMeals} onChange={saveQuickMeals} onClose={() => setSheet(null)} />}
      {sheet === 'photo' && <MealPhotoSheet onAdd={addMeal} onClose={() => setSheet(null)} />}
    </>
  )
}
