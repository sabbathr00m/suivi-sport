import { useState } from 'react'
import { supabase } from '../../lib/supabase'
import { SecondaryButton } from '../../ui/Button'
import { Sheet } from '../../ui/Sheet'
import { PasswordForm } from './PasswordForm'

type Props = {
  email: string
  /** État de la montre, « Montre synchronisée aujourd’hui à 8 h 12 ». */
  syncLine?: string | null
  onClose(): void
}

/** Le compte, derrière l'icône de profil (conception, §8.1) : mot de passe, montre, déconnexion confirmée. */
export function ProfileSheet({ email, syncLine, onClose }: Props) {
  const [confirming, setConfirming] = useState(false)

  return (
    <Sheet title="Profil" onClose={onClose}>
      {syncLine && <p className="texte-secondaire">{syncLine}</p>}
      <PasswordForm email={email} />
      {confirming ? (
        <div className="confirmation">
          <p>Se déconnecter de ce compte ?</p>
          <div className="confirmation__actions">
            <SecondaryButton onClick={() => setConfirming(false)}>Annuler</SecondaryButton>
            <SecondaryButton onClick={() => void supabase.auth.signOut()}>Se déconnecter</SecondaryButton>
          </div>
        </div>
      ) : (
        <SecondaryButton onClick={() => setConfirming(true)}>Se déconnecter</SecondaryButton>
      )}
    </Sheet>
  )
}
