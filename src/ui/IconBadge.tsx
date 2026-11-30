import type { Tone } from './categories'
import { Icon, type IconName } from './Icon'

type Props = { icon: IconName; tone: Tone; size?: number }

/** Icône de catégorie posée sur un rond dans le voile de sa couleur. */
export function IconBadge({ icon, tone, size = 30 }: Props) {
  return (
    <span className={`badge badge--${tone}`} style={{ width: size, height: size }} aria-hidden="true">
      <Icon name={icon} size={Math.round(size * 0.6)} />
    </span>
  )
}
