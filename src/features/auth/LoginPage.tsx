import { useState, type FormEvent } from 'react'
import { supabase } from '../../lib/supabase'
import { isNetworkFailure, type AuthFailure } from './authErrors'

function signInErrorMessage(error: AuthFailure): string {
  if (error.status === 429) return 'Trop de tentatives. Patientez quelques minutes avant de réessayer.'
  return isNetworkFailure(error)
    ? 'Connexion impossible. Vérifiez le réseau, puis réessayez.'
    : 'Adresse ou mot de passe incorrect.'
}

function linkErrorMessage(error: AuthFailure): string {
  if (error.status === 429) {
    return 'Trop de demandes rapprochées. Patientez avant de redemander un lien.'
  }
  return isNetworkFailure(error)
    ? 'Envoi impossible. Vérifiez le réseau, puis réessayez.'
    : 'Envoi impossible. Vérifiez l’adresse, puis réessayez.'
}

export function LoginPage() {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [linkSentTo, setLinkSentTo] = useState<string | null>(null)

  async function handleSignIn(event: FormEvent) {
    event.preventDefault()
    const address = email.trim()
    if (!address || !password) {
      setError('Saisissez votre adresse e-mail et votre mot de passe.')
      return
    }

    setBusy(true)
    setError(null)
    setLinkSentTo(null)
    let failure: string | null = null
    try {
      // Le mot de passe part tel quel : jamais d'espaces retirés.
      const { error: authError } = await supabase.auth.signInWithPassword({
        email: address,
        password,
      })
      if (authError) failure = signInErrorMessage(authError)
    } catch {
      failure = signInErrorMessage({})
    }
    // Succès : la session change et l'application remplace cet écran.
    if (failure === null) return
    setError(failure)
    setBusy(false)
  }

  // Secours : sans mot de passe (oublié ou pas encore défini), un lien par e-mail.
  // Il connecte le navigateur où il s'ouvre, pas forcément l'app installée.
  async function handleSendLink() {
    const address = email.trim()
    if (!address) {
      setError('Saisissez votre adresse e-mail pour recevoir un lien.')
      return
    }

    setBusy(true)
    setError(null)
    setLinkSentTo(null)
    try {
      const { error: authError } = await supabase.auth.signInWithOtp({
        email: address,
        // Compte unique : une adresse inconnue ne doit créer aucun utilisateur.
        options: { shouldCreateUser: false, emailRedirectTo: window.location.origin },
      })
      if (authError) setError(linkErrorMessage(authError))
      else setLinkSentTo(address)
    } catch {
      setError(linkErrorMessage({}))
    } finally {
      setBusy(false)
    }
  }

  return (
    <main className="page page--centered">
      <h1>Suivi sport</h1>

      <form className="card stack" onSubmit={handleSignIn} noValidate>
        <label className="field">
          <span>Adresse e-mail</span>
          <input
            type="email"
            inputMode="email"
            autoComplete="username"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
          />
        </label>
        <label className="field">
          <span>Mot de passe</span>
          <input
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
          />
        </label>
        <button type="submit" className="button" disabled={busy}>
          Se connecter
        </button>
      </form>

      {error && (
        <p role="alert" className="notice notice--error">
          {error}
        </p>
      )}
      {linkSentTo && (
        <p role="status" className="notice">
          Lien envoyé à {linkSentTo}. Ouvrez-le pour vous connecter dans votre navigateur.
        </p>
      )}

      <section className="stack">
        <p className="muted">
          Pas encore de mot de passe, ou oublié ? Recevez un lien de connexion, puis définissez-en
          un depuis l’app.
        </p>
        <button type="button" className="button button--ghost" disabled={busy} onClick={handleSendLink}>
          Recevoir un lien par e-mail
        </button>
      </section>
    </main>
  )
}
