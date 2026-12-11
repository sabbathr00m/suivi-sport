import { formatNumber } from '../../../lib/format'
import { Card } from '../../../ui/Card'
import { Icon } from '../../../ui/Icon'
import { IconBadge } from '../../../ui/IconBadge'
import { StatTile } from '../../../ui/StatTile'
import { ExplainButton } from '../../explain/ExplainButton'
import type { TodayModel } from '../useTodayModel'

const WORD = { bonne: 'Bonne', 'moins-bonne': 'Moins bonne', inconnue: '—' } as const

type Vital = { recent: number | null; usual: number | null }

const valueOf = (vital: Vital) => (vital.recent === null ? '—' : formatNumber(vital.recent, 0))
const usualOf = (vital: Vital) =>
  vital.usual === null ? 'pas encore d’habitude' : `habitude ${formatNumber(vital.usual, 0)}`

/** Carte Récupération (conception, §9.3) : l'état avec son icône et son mot, deux tuiles, une phrase. */
export function RecoveryCard({ recovery }: { recovery: TodayModel['recovery'] }) {
  return (
    <Card label="Récupération" id="carte-recuperation">
      <div className="carte__entete">
        <div className="carte__titre">
          <IconBadge icon="recuperation" tone="coeur" />
          <h2>Récupération</h2>
          <ExplainButton topic="recuperation" />
        </div>
        <span className={`etat etat--${recovery.state}`}>
          {recovery.state === 'bonne' && <Icon name="coche" size={14} />}
          {recovery.state === 'moins-bonne' && <Icon name="attention" size={14} />}
          <span>{WORD[recovery.state]}</span>
        </span>
      </div>
      <div className="tuiles">
        <StatTile
          icon="coeur"
          tone="coeur"
          label="Fréquence au repos"
          value={valueOf(recovery.restingHr)}
          unit={recovery.restingHr.recent === null ? undefined : 'bpm'}
          sub={usualOf(recovery.restingHr)}
          info={<ExplainButton topic="frequence-repos" />}
        />
        <StatTile
          icon="activite"
          tone="coeur"
          label="Variabilité"
          value={valueOf(recovery.hrv)}
          unit={recovery.hrv.recent === null ? undefined : 'ms'}
          sub={usualOf(recovery.hrv)}
          info={<ExplainButton topic="variabilite" />}
        />
      </div>
      <p className="carte__phrase">{recovery.sentence}</p>
    </Card>
  )
}
