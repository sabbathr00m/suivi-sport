import { useState, type FormEvent } from 'react'
import { supabase } from '../../lib/supabase'
import { PrimaryButton } from '../../ui/Button'
import { TextField } from '../../ui/TextField'
import { isNetworkFailure, type AuthFailure } from './authErrors'

/** Longueur minimale exigée ici, au-delà du minimum de Supabase. */
const MIN_LENGTH = 12

function updateErrorMessage(error: AuthFailure): string {
  if (isNetworkFailure(error)) return 'Enregistrement impossible. Vérifiez le réseau, puis réessayez.'
  if (error.code === 'weak_password') {
    return 'Mot de passe jugé trop faible. Choisissez-en un plus long.'
  }
  return 'Mot de passe refusé. Reconnectez-vous, puis réessayez.'
}

type Props = { email: string }

/** Définit ou change le mot de passe du compte connecté. */
export function PasswordForm({ email }: Props) {
  const [password, setPassword] = useState('')
  const [confirmation, setConfirmation] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [saved, setSaved] = useState(false)

  async function handleSubmit(event: FormEvent) {
    event.preventDefault()
    setSaved(false)
    if (password.length < MIN_LENGTH) {
      setError(`Choisissez au moins ${MIN_LENGTH} caractères.`)
      return
    }
    if (password !== confirmation) {
      setError('Les deux saisies ne sont pas identiques.')
      return
    }

    setSaving(true)
    setError(null)
    try {
      const { error: authError } = await supabase.auth.updateUser({ password })
      if (authError) {
        setError(updateErrorMessage(authError))
      } else {
        setSaved(true)
        setPassword('')
        setConfirmation('')
      }
    } catch {
      setError(updateErrorMessage({}))
    } finally {
      setSaving(false)
    }
  }

  return (
    <form className="mot-de-passe" onSubmit={handleSubmit} noValidate>
      {/* Indique au gestionnaire de mots de passe à quel compte rattacher le nouveau mot de passe. */}
      <TextField label="Compte" kind="email" autoComplete="username" value={email} onChange={() => {}} readOnly />
      <TextField
        label="Nouveau mot de passe"
        kind="password"
        autoComplete="new-password"
        value={password}
        onChange={setPassword}
      />
      <TextField
        label="Confirmation"
        kind="password"
        autoComplete="new-password"
        value={confirmation}
        onChange={setConfirmation}
      />
      {error && (
        <p role="alert" className="message-erreur">
          {error}
        </p>
      )}
      {saved && (
        <p role="status" className="feuille__confirmation">
          Mot de passe enregistré. Utilisez-le pour vous connecter sur vos autres appareils.
        </p>
      )}
      <PrimaryButton type="submit" disabled={saving}>
        Enregistrer le mot de passe
      </PrimaryButton>
    </form>
  )
}
