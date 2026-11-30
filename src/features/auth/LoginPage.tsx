import { useId, useState, type FormEvent } from 'react'
import { supabase } from '../../lib/supabase'
import { LinkButton, PrimaryButton, SecondaryButton } from '../../ui/Button'
import { Icon } from '../../ui/Icon'
import { TextField } from '../../ui/TextField'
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

/** Connexion (conception, §8.6) : l'identité de l'app, l'adresse et le mot de passe, le lien replié. */
export function LoginPage() {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [linkSentTo, setLinkSentTo] = useState<string | null>(null)
  const [forgotten, setForgotten] = useState(false)
  const helpId = useId()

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
    <main className="connexion">
      <div className="connexion__identite">
        <span className="connexion__icone" aria-hidden="true">
          <Icon name="seance" size={40} />
        </span>
        <h1 className="grand-titre">Suivi sport</h1>
        <p className="texte-secondaire">Vos séances, vos protéines et votre montre.</p>
      </div>

      <form className="connexion__formulaire" onSubmit={handleSignIn} noValidate>
        <TextField label="Adresse e-mail" kind="email" autoComplete="username" value={email} onChange={setEmail} />
        <TextField
          label="Mot de passe"
          kind="password"
          autoComplete="current-password"
          value={password}
          onChange={setPassword}
        />
        {error && (
          <p role="alert" className="message-erreur">
            {error}
          </p>
        )}
        <PrimaryButton type="submit" disabled={busy}>
          Se connecter
        </PrimaryButton>
      </form>

      {linkSentTo && (
        <p role="status" className="connexion__envoye">
          <Icon name="coche" size={18} />
          {`Lien envoyé à ${linkSentTo}. Ouvrez-le pour vous connecter dans votre navigateur.`}
        </p>
      )}

      <div className="connexion__oubli">
        <LinkButton aria-expanded={forgotten} aria-controls={helpId} onClick={() => setForgotten((open) => !open)}>
          Mot de passe oublié ?
        </LinkButton>
        {forgotten && (
          <div id={helpId} className="connexion__aide">
            <p className="carte__phrase">
              Pas encore de mot de passe, ou oublié ? Recevez un lien de connexion, puis définissez-en un depuis l’app.
            </p>
            <SecondaryButton disabled={busy} onClick={handleSendLink}>
              Recevoir un lien par e-mail
            </SecondaryButton>
          </div>
        )}
      </div>
    </main>
  )
}
