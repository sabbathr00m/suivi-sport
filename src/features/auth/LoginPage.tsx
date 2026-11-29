import { useState, type FormEvent } from 'react'
import { supabase } from '../../lib/supabase'

/** Code à usage unique : 6 chiffres par défaut, jusqu'à 10 si le projet est réglé ainsi. */
const CODE_PATTERN = /^\d{6,10}$/

type AuthFailure = { status?: number }

/** Réseau coupé ou serveur indisponible : la saisie n'y est pour rien. */
const isNetworkFailure = (error: AuthFailure) => !error.status || error.status >= 500

function sendErrorMessage(error: AuthFailure): string {
  if (error.status === 429) {
    return 'Trop de demandes rapprochées. Patientez avant de redemander un e-mail.'
  }
  return isNetworkFailure(error)
    ? 'Connexion impossible. Vérifiez le réseau, puis réessayez.'
    : 'Connexion impossible. Vérifiez l’adresse, puis réessayez.'
}

const CODE_NETWORK_ERROR = 'Vérification impossible. Vérifiez le réseau, puis réessayez.'
const CODE_REJECTED = 'Code invalide ou expiré. Vérifiez-le, ou demandez un nouvel e-mail.'

export function LoginPage() {
  const [email, setEmail] = useState('')
  const [sending, setSending] = useState(false)
  const [sendError, setSendError] = useState<string | null>(null)
  // Adresse à laquelle le dernier e-mail est parti : c'est elle qui valide le code.
  const [sentTo, setSentTo] = useState<string | null>(null)
  const [code, setCode] = useState('')
  const [verifying, setVerifying] = useState(false)
  const [codeError, setCodeError] = useState<string | null>(null)

  async function handleSend(event: FormEvent) {
    event.preventDefault()
    const address = email.trim()
    if (!address) return

    setSending(true)
    setSendError(null)
    setCodeError(null)
    try {
      const { error } = await supabase.auth.signInWithOtp({
        email: address,
        // Compte unique : une adresse inconnue ne doit créer aucun utilisateur.
        options: { shouldCreateUser: false, emailRedirectTo: window.location.origin },
      })
      if (error) {
        // Un code déjà reçu reste valable : son champ reste affiché.
        setSendError(sendErrorMessage(error))
      } else {
        setSentTo(address)
        setCode('')
      }
    } catch {
      setSendError(sendErrorMessage({}))
    } finally {
      setSending(false)
    }
  }

  async function handleVerify(event: FormEvent) {
    event.preventDefault()
    if (sentTo === null) return
    setSendError(null)

    const token = code.replace(/\s/g, '')
    if (!CODE_PATTERN.test(token)) {
      setCodeError('Saisissez le code à 6 chiffres reçu par e-mail.')
      return
    }

    setVerifying(true)
    setCodeError(null)
    let failure: string | null = null
    try {
      const { error } = await supabase.auth.verifyOtp({ email: sentTo, token, type: 'email' })
      if (error) failure = isNetworkFailure(error) ? CODE_NETWORK_ERROR : CODE_REJECTED
    } catch {
      failure = CODE_NETWORK_ERROR
    }
    // Succès : la session change et l'application remplace cet écran.
    if (failure === null) return
    setCodeError(failure)
    setVerifying(false)
  }

  return (
    <main className="page page--centered">
      <h1>Suivi sport</h1>
      <p className="muted">Connexion sans mot de passe, par e-mail.</p>

      <form className="card stack" onSubmit={handleSend}>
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
        <button type="submit" className="button" disabled={sending}>
          Recevoir le lien
        </button>
      </form>

      {sendError && (
        <p role="alert" className="notice notice--error">
          {sendError}
        </p>
      )}

      {sentTo !== null && (
        <form className="card stack" onSubmit={handleVerify} noValidate>
          <p role="status">
            E-mail envoyé à {sentTo}. Saisissez le code qu’il contient, ou ouvrez le lien.
          </p>
          <label className="field">
            <span>Code reçu par e-mail</span>
            <input
              type="text"
              inputMode="numeric"
              // Safari sur iPhone propose alors le code reçu dans Mail ou Messages.
              autoComplete="one-time-code"
              value={code}
              onChange={(event) => setCode(event.target.value)}
            />
          </label>
          {codeError && (
            <p role="alert" className="notice notice--error">
              {codeError}
            </p>
          )}
          <button type="submit" className="button" disabled={verifying}>
            Se connecter
          </button>
        </form>
      )}
    </main>
  )
}
