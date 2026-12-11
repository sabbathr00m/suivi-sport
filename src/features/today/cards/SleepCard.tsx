import { SegmentedBar } from '../../../charts/SegmentedBar'
import { formatHours } from '../../../lib/format'
import { Card, CardHeader } from '../../../ui/Card'
import { ExplainButton } from '../../explain/ExplainButton'
import type { TodayModel } from '../useTodayModel'

type Props = { sleep: TodayModel['sleep']; onOpenDetail(): void }

/** Carte Sommeil : la nuit dernière, ses phases, l'écart à la semaine. */
export function SleepCard({ sleep, onOpenDetail }: Props) {
  return (
    <Card label="Sommeil" id="carte-sommeil">
      <CardHeader
        icon="sommeil"
        tone="sommeil"
        title="Sommeil"
        detail={sleep.title}
        onOpen={onOpenDetail}
        info={<ExplainButton topic="sommeil" />}
      />
      {sleep.hours === null ? (
        <p className="carte__vide">Pas de nuit reçue de la montre</p>
      ) : (
        <>
          <p className="carte__chiffre chiffre">{formatHours(sleep.hours)}</p>
          {sleep.stages && (
            <SegmentedBar
              summary={`Phases de la nuit : ${formatHours(sleep.hours)}`}
              parts={sleep.stages.map((stage) => ({ ...stage, color: `var(--sommeil-${stage.key})` }))}
            />
          )}
          {sleep.comparison && <p className="carte__phrase">{sleep.comparison}</p>}
        </>
      )}
    </Card>
  )
}
