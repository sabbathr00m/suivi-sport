import { formatInTimeZone } from 'date-fns-tz'
import { useCallback, useId, useState } from 'react'
import { daysSinceSync, type SyncState } from '../../lib/domain/health'
import { syncLineOf } from '../../lib/domain/today'
import { parisDay, TIME_ZONE } from '../../lib/domain/week'
import type { WeekStats } from '../../lib/domain/weeklyReview'
import { formatDayMonth, formatWeekRange } from '../../lib/format'
import { PrimaryButton, SecondaryButton } from '../../ui/Button'
import { Icon } from '../../ui/Icon'
import { IconBadge } from '../../ui/IconBadge'
import { Skeleton } from '../../ui/Skeleton'
import { TabHeader } from '../../ui/TabHeader'
import type { ChatContext } from '../chat/types'
import type { Measurement } from '../measurements/measurementsApi'
import { NewMeasurementSheet } from '../measurements/NewMeasurementSheet'
import { useMeasurements } from '../measurements/useMeasurements'
import { useRefreshOnReturn } from '../../navigation/useRefreshOnReturn'
import { ProposalCard } from './ProposalCard'
import { proposalCategory, proposalHeadline, proposalTitle, signalText, workoutsLine } from './reviewText'
import { useWeeklyReview } from './useWeeklyReview'
import { WatchTiles, WeekTiles } from './WeekTiles'

type Props = {
  date: Date
  /** L'onglet est affiché : seule cette condition laisse partir l'analyse (conception, §8.5). */
  active: boolean
  onOpenProfile(): void
  /** « En discuter » : l'assistant de l'app s'ouvre sur la proposition. */
  onDiscuss(context: ChatContext): void
}

const FIRST_REVIEW =
  'Il arrivera une semaine après votre première saisie : une séance, des protéines ou une pesée. La lecture de l’IA et les propositions commenceront ce jour-là.'

/** La première pesée, depuis le Bilan : les mesures ne se lisent qu'une fois la feuille ouverte. */
function FirstWeighInSheet({ date, onSaved, onClose }: { date: Date; onSaved(): void; onClose(): void }) {
  const measurements = useMeasurements(date)
  const save = async (entry: Omit<Measurement, 'measuredOn'>) => {
    const saved = await measurements.save(entry)
    if (saved) onSaved()
    return saved
  }
  return <NewMeasurementSheet date={date} onSave={save} onClose={onClose} />
}

/** État de la montre en bas de page : synchronisation, avertissement à 48 h, ligne discrète à 14 jours. */
function SyncLine({ stats, sync, date }: { stats: WeekStats; sync: SyncState; date: Date }) {
  const lastSyncAt = stats.health?.lastSyncAt ?? null
  if (lastSyncAt === null) return null
  if (sync === 'stopped') {
    return <p className="ligne-synchro">{`Montre : aucun envoi depuis le ${formatInTimeZone(lastSyncAt, TIME_ZONE, 'dd/MM')}.`}</p>
  }
  return (
    <>
      {sync === 'stale' && (
        <p role="alert" className="message-erreur">
          {/* eslint-disable-next-line react/purity -- jours comptés jusqu'à l'heure qu'il est : `date` est gardée toute la journée */}
          {`La montre n’a rien envoyé depuis ${daysSinceSync(lastSyncAt, new Date())} jours.`}
        </p>
      )}
      <p className="ligne-synchro">
        <Icon name="coche" size={16} />
        {syncLineOf(lastSyncAt, parisDay(date))}
      </p>
    </>
  )
}

/** Onglet Bilan (conception, §8.5 ; maquettes 10:355, 10:557, 12:620). */
export function ReviewPage({ date, active, onOpenProfile, onDiscuss }: Props) {
  const review = useWeeklyReview(date, active)
  // Une pesée ou un repas saisis ailleurs changent la semaine : le bilan se relit au retour,
  // sauf pendant l'analyse, qu'une relecture relancerait (un second appel payé au modèle).
  const { generating, reload } = review
  const refreshOnReturn = useCallback(() => {
    if (!generating) reload()
  }, [generating, reload])
  useRefreshOnReturn(active, refreshOnReturn)
  const [weighing, setWeighing] = useState(false)
  // Caché (le mode séance rouvert d'un geste avant), le Bilan reste monté : la feuille de la première
  // pesée se ferme, sinon elle laisserait figée la page affichée à sa place.
  if (!active && weighing) setWeighing(false)
  const readingId = useId()
  const decideId = useId()
  const figuresId = useId()
  const pointsId = useId()
  const firstId = useId()
  const watchId = useId()

  const { stats } = review
  const header = (
    <TabHeader
      title="Bilan"
      subtitle={stats ? `Semaine ${formatWeekRange(stats.from, stats.to)}` : undefined}
      onProfile={onOpenProfile}
    />
  )
  const watch = Boolean(stats?.health && stats.health.lastSyncAt !== null && review.sync !== 'stopped')

  if (review.loading && !stats) {
    return (
      <div className="ecran__contenu bilan" aria-busy="true">
        {header}
        <p className="visually-hidden" role="status">
          Chargement du bilan…
        </p>
        <div className="carte">
          <Skeleton lines={3} />
        </div>
        <div className="carte">
          <Skeleton lines={4} />
        </div>
      </div>
    )
  }

  if (review.error) {
    return (
      <div className="ecran__contenu bilan">
        {header}
        <div className="carte detail__vide">
          <p role="alert">Chargement impossible. Vérifiez le réseau, puis réessayez.</p>
          <SecondaryButton onClick={review.reload}>Réessayer</SecondaryButton>
        </div>
      </div>
    )
  }

  // Avant le premier bilan (maquette 12:620) : ce qui arrive, et déjà la semaine de la montre.
  if (review.empty || !stats) {
    return (
      <div className="ecran__contenu bilan">
        {header}
        <section className="carte" aria-labelledby={firstId}>
          <div className="carte__titre">
            <IconBadge icon="etincelle" tone="teinte" />
            <h2 id={firstId}>Votre premier bilan</h2>
          </div>
          <p className="carte__phrase">
            {review.firstReviewOn ? `Votre premier bilan arrivera le ${formatDayMonth(review.firstReviewOn)}.` : FIRST_REVIEW}
          </p>
          {!review.firstReviewOn && <PrimaryButton onClick={() => setWeighing(true)}>Faire ma première pesée</PrimaryButton>}
        </section>
        {watch && stats?.health && (
          <section className="section-detail" aria-labelledby={watchId}>
            <h2 id={watchId} className="section-detail__titre">
              La semaine de votre montre
            </h2>
            <div className="tuiles">
              <WatchTiles health={stats.health} warned={new Set()} />
            </div>
          </section>
        )}
        <div className="carte">
          <h2 className="carte__titre-seul">Entraînement, protéines et corps</h2>
          <p className="carte__phrase">Leurs chiffres s’ajouteront ici dès vos premières saisies.</p>
        </div>
        {stats && <SyncLine stats={stats} sync={review.sync} date={date} />}
        {weighing && <FirstWeighInSheet date={date} onSaved={review.reload} onClose={() => setWeighing(false)} />}
      </div>
    )
  }

  const pending = review.proposals.filter((proposal) => proposal.status === 'pending').length
  const showReading =
    review.commentary.length > 0 || review.established || review.waitingForSync || review.generating || review.generationError !== null
  const busy = review.waitingForSync || review.generating || review.generationError !== null
  const workouts = watch && stats.health ? workoutsLine(stats.health) : null

  return (
    <div className="ecran__contenu bilan">
      {header}

      {showReading && (
        <section className="carte" aria-labelledby={readingId}>
          <div className="carte__titre">
            <IconBadge icon="etincelle" tone="teinte" />
            <h2 id={readingId}>Lecture de la semaine</h2>
          </div>
          {review.commentary.length > 0 ? (
            <ul className="lecture">
              {review.commentary.map((sentence, index) => (
                <li key={index}>{sentence}</li>
              ))}
            </ul>
          ) : (
            review.established && <p className="carte__phrase">Lecture indisponible cette semaine.</p>
          )}
          {review.waitingForSync && (
            <>
              {/* Montre à jour depuis minuit, mais pas les nuits : seule « Mesures » les envoie (voir
                  waitsForWatch). La ligne du bas dit « synchronisée aujourd'hui » : on dit quoi manque. */}
              <p className="carte__phrase" role="status">
                {review.sync === 'fresh'
                  ? 'En attente des nuits de la montre (envoi « Mesures »)…'
                  : 'En attente de la synchronisation de la montre…'}
              </p>
              <SecondaryButton onClick={review.establishNow}>Établir le bilan sans attendre</SecondaryButton>
            </>
          )}
          {review.generating && (
            <p className="carte__phrase" role="status">
              Analyse de la semaine en cours…
            </p>
          )}
          {review.generationError && (
            <>
              <p role="alert" className="message-erreur">
                {review.generationError}
              </p>
              {/* La semaine passée ne s'analyse plus : la relance serait refusée. */}
              {!review.weekPassed && (
                <SecondaryButton onClick={review.retryGeneration}>Relancer l’analyse</SecondaryButton>
              )}
            </>
          )}
        </section>
      )}

      {(review.proposals.length > 0 || !busy) && (
        <section className="section-detail" aria-labelledby={decideId}>
          <h2 id={decideId} className="section-detail__titre bilan__titre-nombre">
            À décider
            {pending > 0 && <span className="pastille-nombre">{pending}</span>}
          </h2>
          {review.proposals.length === 0 ? (
            <p className="carte carte__phrase">Aucun ajustement proposé cette semaine.</p>
          ) : (
            review.proposals.map((proposal) => (
              <ProposalCard
                key={proposal.id}
                proposal={proposal}
                category={proposalCategory(proposal, review.names)}
                headline={proposalHeadline(proposal, review.names, stats.protein.targetG, review.repSpans)}
                onAccept={() => void review.accept(proposal.id)}
                onRefuse={() => void review.refuse(proposal.id)}
                onDiscuss={() =>
                  onDiscuss({
                    kind: 'proposal',
                    proposalId: proposal.id,
                    proposalKind: proposal.kind,
                    title: proposalTitle(proposal, review.names, review.repSpans),
                    rationale: proposal.rationale,
                  })
                }
              />
            ))
          )}
        </section>
      )}

      <section className="section-detail" aria-labelledby={figuresId}>
        <h2 id={figuresId} className="section-detail__titre">
          Chiffres de la semaine
        </h2>
        <WeekTiles stats={stats} weighIn={review.weekWeighIn} signals={review.signals} watch={watch} />
        {workouts && <p className="texte-secondaire">{workouts}</p>}
      </section>

      {review.signals.length > 0 && (
        <section className="section-detail" aria-labelledby={pointsId}>
          <h2 id={pointsId} className="section-detail__titre">
            Points d’attention
          </h2>
          <ul className="carte points-attention">
            {review.signals.map((signal, index) => (
              <li key={`${signal.kind}-${index}`}>
                <Icon name="attention" size={18} />
                <span>{signalText(signal)}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <SyncLine stats={stats} sync={review.sync} date={date} />
    </div>
  )
}
