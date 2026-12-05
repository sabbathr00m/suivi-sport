import { useId, type ReactNode } from 'react'
import { MiniBars } from '../../charts/MiniBars'
import { MiniLine } from '../../charts/MiniLine'
import type { Detail } from '../../navigation/routes'
import { useRefreshOnReturn } from '../../navigation/useRefreshOnReturn'
import type { Category } from '../../ui/categories'
import { Icon, type IconName } from '../../ui/Icon'
import { IconBadge } from '../../ui/IconBadge'
import { TabHeader } from '../../ui/TabHeader'
import { WEEK_STATE_LABEL, WEEKDAY_NAMES } from '../../ui/weekdays'
import { useBrowseModel, type BrowseModel } from './useBrowseModel'

type Props = {
  date: Date
  onOpenDetail(detail: Detail): void
  onOpenProfile(): void
  /** Faux sous un détail ou un autre onglet ; au retour, Parcourir se relit. */
  visible?: boolean
}

type TileProps = {
  tone: Category
  icon: IconName
  title: string
  value: string | null
  sub: string
  onOpen(): void
  children?: ReactNode
}

/** Tuile de Parcourir : toute la tuile mène au détail ; VoiceOver lit son titre, puis sa valeur. */
function Tile({ tone, icon, title, value, sub, onOpen, children }: TileProps) {
  const descriptionId = useId()
  return (
    <button
      type="button"
      className={`tuile-parcourir tuile-parcourir--${tone}`}
      aria-label={`Voir le détail : ${title}`}
      aria-describedby={descriptionId}
      onClick={onOpen}
    >
      <span className="tuile-parcourir__entete">
        <IconBadge icon={icon} tone={tone} size={28} />
        {title}
      </span>
      <span id={descriptionId} className="tuile-parcourir__chiffres">
        {value !== null && <span className="tuile-parcourir__valeur">{value}</span>}
        <span className="tuile-parcourir__sous">{sub}</span>
      </span>
      {children && <span className="tuile-parcourir__graphique">{children}</span>}
    </button>
  )
}

function Tiles({ model, onOpenDetail }: { model: BrowseModel; onOpenDetail(detail: Detail): void }) {
  const { training, body, protein, sleep, activity, heart } = model
  return (
    <div className="tuiles-parcourir">
      <Tile tone="seance" icon="seance" title="Entraînement" value={training.value} sub={training.sub} onOpen={() => onOpenDetail('entrainement')}>
        <span className="tuile-parcourir__jours" aria-hidden="true">
          {training.week.map((day) => (
            <span
              key={day.weekday}
              className={`semaine__jour semaine__jour--${day.state}`}
              aria-label={`${WEEKDAY_NAMES[day.weekday - 1]}, ${WEEK_STATE_LABEL[day.state]}`}
            >
              {day.letter}
            </span>
          ))}
        </span>
      </Tile>
      <Tile tone="corps" icon="corps" title="Corps" value={body.value} sub={body.sub} onOpen={() => onOpenDetail('corps')}>
        {body.points.length > 1 && <MiniLine values={body.points} tone="corps" wide />}
      </Tile>
      <Tile tone="proteines" icon="proteines" title="Protéines" value={protein.value} sub={protein.sub} onOpen={() => onOpenDetail('proteines')}>
        <MiniBars values={protein.grams} max={protein.max} tone="proteines" emphasizeLast wide />
      </Tile>
      <Tile tone="sommeil" icon="sommeil" title="Sommeil" value={sleep.value} sub={sleep.sub} onOpen={() => onOpenDetail('sommeil')}>
        <MiniBars values={sleep.points} max={sleep.max} tone="sommeil" wide />
      </Tile>
      <Tile tone="activite" icon="activite" title="Activité" value={activity.value} sub="pas par jour en moyenne" onOpen={() => onOpenDetail('activite')}>
        <MiniBars values={activity.points} max={activity.max} tone="activite" wide />
      </Tile>
      <Tile tone="coeur" icon="coeur" title="Cœur" value={heart.value} sub={'au repos, moyenne 7 jours'} onOpen={() => onOpenDetail('coeur')}>
        {heart.points.length > 1 && <MiniLine values={heart.points} tone="coeur" wide />}
      </Tile>
    </div>
  )
}

function OtherMeasures({ model, onOpenDetail }: { model: BrowseModel; onOpenDetail(detail: Detail): void }) {
  const titleId = useId()
  const rows: { icon: IconName; tone: Category; name: string; value: string; detail: Detail }[] = [
    { icon: 'activite', tone: 'activite', name: 'Distance', value: model.others.distance, detail: 'activite' },
    { icon: 'activite', tone: 'activite', name: 'Minutes d’exercice', value: model.others.exercise, detail: 'activite' },
    { icon: 'activite', tone: 'activite', name: 'Heures debout', value: model.others.stand, detail: 'activite' },
    { icon: 'activite', tone: 'activite', name: 'Étages montés', value: model.others.flights, detail: 'activite' },
    { icon: 'coeur', tone: 'coeur', name: 'VO2 max', value: model.others.vo2max, detail: 'coeur' },
    { icon: 'coeur', tone: 'coeur', name: 'Variabilité cardiaque', value: model.others.hrv, detail: 'coeur' },
  ]
  return (
    <section className="carte autres-mesures" aria-labelledby={titleId}>
      <h2 id={titleId} className="autres-mesures__titre">
        Autres mesures de la montre
      </h2>
      <ul className="autres-mesures__liste">
        {rows.map((row) => (
          <li key={row.name}>
            <button
              type="button"
              className="mesure"
              // VoiceOver lit « Distance, 1,3 km hier » ; un tiret se dit « pas de mesure ».
              aria-label={`${row.name}, ${row.value === '—' ? 'pas de mesure' : row.value.replace(/ /g, ' ')}`}
              onClick={() => onOpenDetail(row.detail)}
            >
              <IconBadge icon={row.icon} tone={row.tone} size={26} />
              <span className="mesure__nom">{row.name}</span>
              <span className="mesure__valeur">{row.value}</span>
              <Icon name="chevron" size={16} />
            </button>
          </li>
        ))}
      </ul>
    </section>
  )
}

/** Onglet Parcourir (conception, §8.4 ; maquette 8:187). */
export function BrowsePage({ date, onOpenDetail, onOpenProfile, visible = true }: Props) {
  const { model, retry } = useBrowseModel(date, visible)
  useRefreshOnReturn(visible, retry)

  return (
    <div className="ecran__contenu parcourir">
      <TabHeader title="Parcourir" onProfile={onOpenProfile} />
      {model ? (
        <>
          <Tiles model={model} onOpenDetail={onOpenDetail} />
          <OtherMeasures model={model} onOpenDetail={onOpenDetail} />
        </>
      ) : (
        <div aria-busy="true">
          <p className="visually-hidden" role="status">
            Chargement…
          </p>
          <div className="tuiles-parcourir" aria-hidden="true">
            {Array.from({ length: 6 }, (_, index) => (
              <span key={index} className="tuile-parcourir tuile-parcourir--squelette">
                <span className="squelette__ligne" />
              </span>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
