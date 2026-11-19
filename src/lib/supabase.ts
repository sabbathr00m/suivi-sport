import { createClient } from '@supabase/supabase-js'
import type { Database } from './database.types'

const url = import.meta.env.VITE_SUPABASE_URL
// Clé « publishable » : publique par conception, l'accès aux données est tenu par la RLS.
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY

if (!url || !anonKey) {
  throw new Error(
    'Variables VITE_SUPABASE_URL et VITE_SUPABASE_ANON_KEY manquantes : lancer `vercel env pull .env.local`.',
  )
}

export const supabase = createClient<Database>(url, anonKey)
