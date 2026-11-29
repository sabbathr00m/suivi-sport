/** Ce que l'on lit d'une erreur Supabase Auth pour choisir le message à afficher. */
export type AuthFailure = { status?: number; code?: string }

/** Réseau coupé ou serveur indisponible : la saisie n'y est pour rien. */
export const isNetworkFailure = (error: AuthFailure) => !error.status || error.status >= 500
