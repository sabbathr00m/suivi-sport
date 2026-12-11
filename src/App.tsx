import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { LoginPage } from './features/auth/LoginPage'
import { ProfileSheet } from './features/auth/ProfileSheet'
import { useSession } from './features/auth/useSession'
import { ActivityDetail } from './features/browse/ActivityDetail'
import { BrowsePage } from './features/browse/BrowsePage'
import { HeartDetail } from './features/browse/HeartDetail'
import { SleepDetail } from './features/browse/SleepDetail'
import { TrainingDetail } from './features/browse/TrainingDetail'
import { AskCoachContext } from './features/chat/askCoachContext'
import { ChatPanel } from './features/chat/ChatPanel'
import type { ChatContext } from './features/chat/types'
import { ExplainContext, type ExplainRequest } from './features/explain/explainContext'
import { ExplainSheet } from './features/explain/ExplainSheet'
import { BodyDetail } from './features/measurements/BodyDetail'
import { createNutritionDays, NutritionDaysContext } from './features/nutrition/nutritionDays'
import { ProteinDetail } from './features/nutrition/ProteinDetail'
import { ReviewPage } from './features/review/ReviewPage'
import { SessionLogContext } from './features/session/sessionLogContext'
import { SessionMode } from './features/session/SessionMode'
import { useSessionLog } from './features/session/useSessionLog'
import { TodayPage } from './features/today/TodayPage'
import { shouldOpenSession } from './lib/domain/today'
import { sessionProgress } from './lib/domain/training'
import { parisDay } from './lib/domain/week'
import { toHash, type Detail } from './navigation/routes'
import { useNavigation } from './navigation/useNavigation'
import { TabBar } from './ui/TabBar'

/** Page de détail ouverte dans un onglet ; son retour porte le nom de l'onglet. */
function DetailScreen({ detail, date, backLabel, onBack }: { detail: Detail; date: Date; backLabel: string; onBack(): void }) {
  switch (detail) {
    case 'sommeil':
      return <SleepDetail date={date} backLabel={backLabel} onBack={onBack} />
    case 'activite':
      return <ActivityDetail date={date} backLabel={backLabel} onBack={onBack} />
    case 'coeur':
      return <HeartDetail date={date} backLabel={backLabel} onBack={onBack} />
    case 'corps':
      return <BodyDetail date={date} backLabel={backLabel} onBack={onBack} />
    case 'proteines':
      return <ProteinDetail date={date} backLabel={backLabel} onBack={onBack} />
    case 'entrainement':
      return <TrainingDetail date={date} backLabel={backLabel} onBack={onBack} />
  }
}

export default function App() {
  const { session, loading } = useSession()
  const [today, setToday] = useState(() => new Date())

  // Une app posée sur l'écran d'accueil est reprise sans rechargement : au retour,
  // si le jour a changé à Paris, on bascule sur la nouvelle date.
  useEffect(() => {
    function refresh() {
      if (document.visibilityState !== 'visible') return
      const now = new Date()
      setToday((previous) => (parisDay(previous) === parisDay(now) ? previous : now))
    }
    document.addEventListener('visibilitychange', refresh)
    window.addEventListener('focus', refresh)
    return () => {
      document.removeEventListener('visibilitychange', refresh)
      window.removeEventListener('focus', refresh)
    }
  }, [])

  if (loading) return <main aria-busy="true" />
  if (!session) return <LoginPage />

  return <Shell email={session.user.email ?? ''} today={today} />
}

/**
 * Coquille à trois onglets (conception, §8.1). Les onglets restent montés : en changer
 * n'efface jamais l'écran. Les pages provisoires sont remplacées tâche après tâche.
 */
/**
 * Au lancement, une séance en cours (des séries, ni complète ni arrêtée, la dernière il y a
 * moins de 2 heures) rouvre directement le mode séance (conception, §8.1). Lu une seule fois.
 */
function LaunchCheck({ date, onDecide }: { date: Date; onDecide(open: boolean): void }) {
  const log = useSessionLog(date)
  const decided = useRef(false)

  useEffect(() => {
    if (log.loading || decided.current) return
    decided.current = true
    onDecide(
      !log.error &&
        shouldOpenSession({
          setsLogged: log.sets.length,
          complete: sessionProgress(log.day?.exercises ?? [], log.sets).complete,
          ended: log.ended,
          lastSetAt: log.lastSetAt,
          now: new Date(),
        }),
    )
  })

  return null
}

/**
 * Le journal de séance du jour, tenu une seule fois pour toute la coquille : Aujourd'hui, le
 * contrôle de lancement et le mode séance en partagent la même copie, donc la même file de séries
 * en attente (pertes P1 à P5 du contrôle du 03/12).
 */
function SessionLogProvider({ date, children }: { date: Date; children: ReactNode }) {
  const log = useSessionLog(date)
  const day = parisDay(date)
  const value = useMemo(() => ({ day, log }), [day, log])
  return <SessionLogContext.Provider value={value}>{children}</SessionLogContext.Provider>
}

/**
 * « Demander au coach » depuis n'importe quel écran, pages de détail comprises : l'assistant de la
 * journée s'ouvre avec le même contexte que l'en-tête d'Aujourd'hui (la séance commencée, sinon la
 * suivante) et la question proposée dans le champ (11/12/2026). Composant à part : une série
 * enregistrée ne redessine pas les écrans, ses enfants restant les mêmes éléments.
 */
function AskCoachProvider({
  date,
  onOpen,
  children,
}: {
  date: Date
  onOpen(context: ChatContext): void
  children: ReactNode
}) {
  // Le journal partagé de la coquille : aucune lecture de plus.
  const log = useSessionLog(date)
  const day = parisDay(date)
  const programDayId = log.day?.id ?? null
  const sessionName = log.day?.name ?? null
  const ask = useCallback(
    (draft: string) => onOpen({ kind: 'session', day, programDayId, sessionName, exerciseId: null, draft }),
    [onOpen, day, programDayId, sessionName],
  )
  return <AskCoachContext.Provider value={ask}>{children}</AskCoachContext.Provider>
}

function Shell({ email, today }: { email: string; today: Date }) {
  // Une seule copie de chaque journée de repas pour tous les écrans, mode séance compris.
  const [nutritionDays] = useState(createNutritionDays)
  return (
    <NutritionDaysContext.Provider value={nutritionDays}>
      <SessionLogProvider date={today}>
        <ShellScreens email={email} today={today} />
      </SessionLogProvider>
    </NutritionDaysContext.Provider>
  )
}

function ShellScreens({ email, today }: { email: string; today: Date }) {
  const { route, openTab, openDetail, openSession, back } = useNavigation()
  const [profileOpen, setProfileOpen] = useState(false)
  const [assistant, setAssistant] = useState<ChatContext | null>(null)
  // Lancée directement en mode séance, l'app n'a rien à vérifier.
  const [launchChecked, setLaunchChecked] = useState(() => route.session)
  // Une fois ouvert, le mode séance reste monté, caché sous les onglets : y revenir retrouve ses
  // réglages et son exercice en cours, même hors réseau (M1).
  const [sessionOpened, setSessionOpened] = useState(route.session)
  if (route.session && !sessionOpened) setSessionOpened(true)
  const openProfile = () => setProfileOpen(true)

  // Explication d'un chiffre (« i », 11/12/2026), tenue par la coquille comme le profil : elle se
  // ferme quand on quitte son écran ou son jour (geste retour, mode séance rouvert d'un geste avant,
  // nouveau jour) et ne revient pas, comme les feuilles d'Aujourd'hui. Remise à zéro pendant le
  // rendu, comme le mode séance ci-dessus, jamais dans un effet.
  const where = `${toHash(route)} ${parisDay(today)}`
  const [explained, setExplained] = useState<(ExplainRequest & { where: string }) | null>(null)
  if (explained !== null && explained.where !== where) setExplained(null)
  const explain = useCallback((request: ExplainRequest) => setExplained({ ...request, where }), [where])

  // Une page de détail s'ouvre en haut, pas à la hauteur de la tuile touchée.
  useEffect(() => {
    if (route.detail) document.documentElement.scrollTop = 0
  }, [route.detail])

  // Un seul assistant, ouvert depuis Aujourd'hui, le mode séance, le Bilan ou « Demander au coach »,
  // avec le contexte de l'endroit. Une nouvelle question proposée remonte le panneau.
  const assistantPanel = assistant && (
    <ChatPanel
      key={
        assistant.kind === 'proposal'
          ? assistant.proposalId
          : `${assistant.day}:${assistant.exerciseId ?? ''}:${assistant.draft ?? ''}`
      }
      context={assistant}
      title={assistant.kind === 'proposal' ? 'En discuter' : 'Assistant'}
      onClose={() => setAssistant(null)}
    />
  )

  // Les onglets restent montés sous le mode séance, cachés : en revenir ne relit que ce qui a pu changer.
  const tabs = !route.session

  return (
    <AskCoachProvider date={today} onOpen={setAssistant}>
      <ExplainContext.Provider value={explain}>
      <div className="coquille">
        {!launchChecked && (
          <LaunchCheck
            date={today}
            onDecide={(open) => {
              setLaunchChecked(true)
              if (open) openSession()
            }}
          />
        )}
        {sessionOpened && (
          // Mode séance : plein écran, au-dessus des onglets, sans barre d'onglets (conception, §8.1).
          // Remonté au changement de jour : rien de la veille ne s'affiche comme du jour.
          <div hidden={!route.session}>
            <SessionMode key={parisDay(today)} date={today} visible={route.session} onBack={back} onOpenAssistant={setAssistant} />
          </div>
        )}
        <div className="ecran" hidden={!tabs || route.tab !== 'aujourdhui'}>
          {/* Gardée montée sous un détail ; remontée au changement de jour, rien de la veille ne s'affiche comme du jour. */}
          <div hidden={route.detail !== null}>
            <TodayPage
              key={parisDay(today)}
              date={today}
              visible={tabs && route.tab === 'aujourdhui' && route.detail === null}
              nav={{
                startSession: openSession,
                openDetail,
                openBilan: () => openTab('bilan'),
                openAssistant: setAssistant,
                openProfile,
              }}
            />
          </div>
          {route.tab === 'aujourdhui' && route.detail && (
            <DetailScreen detail={route.detail} date={today} backLabel="Aujourd’hui" onBack={back} />
          )}
        </div>
        <div className="ecran" hidden={!tabs || route.tab !== 'parcourir'}>
          <div hidden={route.detail !== null}>
            <BrowsePage
              date={today}
              onOpenDetail={openDetail}
              onOpenProfile={openProfile}
              visible={tabs && route.tab === 'parcourir' && route.detail === null}
            />
          </div>
          {route.tab === 'parcourir' && route.detail && (
            <DetailScreen detail={route.detail} date={today} backLabel="Parcourir" onBack={back} />
          )}
        </div>
        <div className="ecran" hidden={!tabs || route.tab !== 'bilan'}>
          {/* Gardé monté pour ses chiffres ; l'analyse ne part que l'onglet affiché (conception, §8.5). */}
          <ReviewPage date={today} active={tabs && route.tab === 'bilan'} onOpenProfile={openProfile} onDiscuss={setAssistant} />
        </div>
        {tabs && <TabBar tab={route.tab} onChange={openTab} />}
        {tabs && profileOpen && <ProfileSheet email={email} onClose={() => setProfileOpen(false)} />}
        {explained && <ExplainSheet topic={explained.topic} shown={explained.shown} onClose={() => setExplained(null)} />}
        {assistantPanel}
      </div>
      </ExplainContext.Provider>
    </AskCoachProvider>
  )
}
