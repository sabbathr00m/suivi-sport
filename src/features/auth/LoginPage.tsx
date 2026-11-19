import { useState, type FormEvent } from 'react'
import { supabase } from '../../lib/supabase'

type Status =
  | { kind: 'idle' }
  | { kind: 'sending' }
  | { kind: 'sent'; email: string }
  | { kind: 'error' }

export function LoginPage() {
  const [email, setEmail] = useState('')
  const [status, setStatus] = useState<Status>({ kind: 'idle' })

  async function handleSubmit(event: FormEvent) {
    event.preventDefault()
    const address = email.trim()
    if (!address) return

    setStatus({ kind: 'sending' })
    const { error } = await supabase.auth.signInWithOtp({
      email: address,
      // Compte unique : une adresse inconnue ne doit créer aucun utilisateur.
      options: { shouldCreateUser: false, emailRedirectTo: window.location.origin },
    })
    setStatus(error ? { kind: 'error' } : { kind: 'sent', email: address })
  }

  return (
    <main className="page page--centered">
      <h1>Suivi sport</h1>
      <p className="muted">Connexion par lien magique, sans mot de passe.</p>

      <form className="card stack" onSubmit={handleSubmit}>
        <label className="field">
          <span>Adresse e-mail</span>
          <input
            type="email"
            inputMode="email"
            autoComplete="email"
            required
            value={email}
            onChange={(event) => setEmail(event.target.value)}
          />
        </label>
        <button type="submit" className="button" disabled={status.kind === 'sending'}>
          Recevoir le lien
        </button>
      </form>

      {status.kind === 'sent' && (
        <p role="status" className="notice">
          Lien envoyé à {status.email}. Ouvrez-le depuis ce téléphone.
        </p>
      )}
      {status.kind === 'error' && (
        <p role="alert" className="notice notice--error">
          Connexion impossible. Vérifiez l’adresse, puis réessayez.
        </p>
      )}
    </main>
  )
}
