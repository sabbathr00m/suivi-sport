// Types de la base Supabase, alignés sur supabase/migrations (0001_schema, 0003_seed, 0004_bilan, 0007_sante, 0008_pesees, 0009_maison).
// Forme compacte écrite à la main à partir de la sortie de `generate_typescript_types` :
// à régénérer (ou à mettre à jour) à chaque migration qui touche le schéma.

export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type SessionStatus = 'done' | 'partial' | 'skipped'
export type ProposalStatus = 'pending' | 'accepted' | 'rejected'
export type ExerciseUnit = 'reps' | 'seconds'

/** Décrit une table : `Optional` liste les colonnes qui ont une valeur par défaut ou sont nullables. */
type Table<Row, Optional extends keyof Row, Relationships = []> = {
  Row: Row
  Insert: Omit<Row, Optional> & Partial<Pick<Row, Optional>>
  Update: Partial<Row>
  Relationships: Relationships
}

type Rel<Name extends string, Column extends string, Referenced extends string> = {
  foreignKeyName: Name
  columns: [Column]
  isOneToOne: false
  referencedRelation: Referenced
  referencedColumns: ['id']
}

type ProfileRow = {
  user_id: string
  height_cm: number | null
  protein_target_g: number
  weekly_loss_target_kg: number | null
  quick_meals: Json
  /** Charges possibles de l'haltère réglable (kg), en ordre croissant ; vide si inconnues. */
  dumbbell_loads: number[]
  /** Matériel disponible ; `null` : tout le catalogue. */
  available_equipment: string[] | null
  created_at: string
  updated_at: string
  /** Charges possibles de l'haltère, triées (0009_maison) ; vide quand on ne les connaît pas. */
  dumbbell_loads: number[]
  /** Matériel disponible (0009_maison) ; `null` : tout le matériel. */
  available_equipment: string[] | null
}

type ExerciseRow = {
  id: string
  user_id: string
  slug: string
  name: string
  muscle_group: string
  equipment: string
  unit: ExerciseUnit
  tracks_load: boolean
  alternative_slugs: string[]
  created_at: string
}

type ProposalRow = {
  id: string
  user_id: string
  proposed_on: string
  /** Sorte : 'load' | 'volume' | 'protein_target' | 'exercise_swap'. */
  type: string
  /** `{ target, change }` */
  content: Json
  reasoning: string
  status: ProposalStatus
  decided_at: string | null
  created_at: string
  review_id: string | null
}

type WeeklyReviewRow = {
  id: string
  user_id: string
  /** Lundi de la semaine où le bilan a été établi. */
  week_of: string
  created_at: string
  signals: Json
  summary: Json
  discarded: Json
  model: string | null
  input_tokens: number | null
  output_tokens: number | null
  /** Commentaire du bilan sur les données de santé. */
  commentary: Json
}

type HealthDailyRow = {
  user_id: string
  day: string
  /** 'steps' | 'resting_hr' | 'hrv' | 'vo2max' | 'distance_km' | 'flights' | 'exercise_min' | 'stand_hours' | 'hr_recovery' */
  metric: string
  value: number
  updated_at: string
}

type HealthSleepRow = {
  user_id: string
  night: string
  asleep_h: number
  deep_h: number | null
  core_h: number | null
  rem_h: number | null
  awake_h: number | null
  in_bed_h: number | null
  sleep_start: string | null
  sleep_end: string | null
  updated_at: string
}

type HealthWorkoutRow = {
  user_id: string
  external_id: string
  kind: string
  started_at: string
  ended_at: string
  duration_s: number
  avg_hr: number | null
  max_hr: number | null
  distance_km: number | null
  updated_at: string
}

type HealthSyncRow = {
  id: string
  user_id: string
  received_at: string
  automation: string | null
  days: number
  nights: number
  workouts: number
  weigh_ins: number
  ignored: string[]
}

type ProgramVersionRow = {
  id: string
  user_id: string
  version: number
  is_active: boolean
  source_proposal_id: string | null
  note: string | null
  created_at: string
}

type ProgramDayRow = {
  id: string
  user_id: string
  program_version_id: string
  weekday: number
  name: string
  /** Échauffement du jour : `{ minutes, steps: [{ label, dose, guide }] }`, ou `null`. */
  warmup: Json | null
  /** Retour au calme du jour, même forme, ou `null`. */
  cooldown: Json | null
}

type ProgramExerciseRow = {
  id: string
  user_id: string
  program_day_id: string
  exercise_id: string
  position: number
  target_sets: number
  target_reps_min: number
  target_reps_max: number
  note: string | null
  /** Charge de départ fixée par une proposition acceptée (migration 0005). */
  target_load_kg: number | null
}

type SessionRow = {
  id: string
  user_id: string
  session_date: string
  program_day_id: string | null
  status: SessionStatus
  skip_reason: string | null
  created_at: string
}

type SessionSetRow = {
  id: string
  user_id: string
  session_id: string
  exercise_id: string
  set_number: number
  /** Nul pour un exercice au poids du corps. */
  load_kg: number | null
  reps: number
  performed_at: string
}

type NutritionDayRow = {
  id: string
  user_id: string
  day: string
  /**
   * Saisies du jour : [{ label, grams, time? }] ; time « HH:MM », heure de Paris, notée depuis le
   * 11/12/2026 (absente des saisies plus anciennes et de celles réécrites par l’ancienne version).
   */
  entries: Json
  protein_g: number
  target_met: boolean
  deviation_declared: boolean
  created_at: string
}

type MeasurementRow = {
  id: string
  user_id: string
  measured_on: string
  weight_kg: number
  waist_cm: number
  arm_cm: number | null
  thigh_cm: number | null
  chest_cm: number | null
  created_at: string
}

/** Pesée horodatée (0008_pesees) : la balance par Apple Santé, ou une saisie à la main. */
type WeighInRow = {
  id: string
  user_id: string
  measured_at: string
  weight_kg: number
  source: 'sante' | 'manuel'
  created_at: string
}

/** Tour de taille et mensurations sans poids (0008_pesees) : une ligne par jour. */
type TapeMeasurementRow = {
  id: string
  user_id: string
  measured_on: string
  waist_cm: number | null
  arm_cm: number | null
  thigh_cm: number | null
  chest_cm: number | null
  created_at: string
}

type ChatMessageRow = {
  id: string
  user_id: string
  role: string
  content: string
  proposal_id: string | null
  created_at: string
}

export type Database = {
  // Permet à createClient d'instancier les bonnes options PostgREST.
  __InternalSupabase: {
    PostgrestVersion: '14.18'
  }
  public: {
    Tables: {
      profile: Table<
        ProfileRow,
        | 'user_id'
        | 'height_cm'
        | 'protein_target_g'
        | 'weekly_loss_target_kg'
        | 'quick_meals'
        | 'dumbbell_loads'
        | 'available_equipment'
        | 'created_at'
        | 'updated_at'
        | 'dumbbell_loads'
        | 'available_equipment'
      >
      exercises: Table<
        ExerciseRow,
        'id' | 'user_id' | 'unit' | 'tracks_load' | 'alternative_slugs' | 'created_at'
      >
      proposals: Table<
        ProposalRow,
        'id' | 'user_id' | 'proposed_on' | 'status' | 'decided_at' | 'created_at' | 'review_id',
        [Rel<'proposals_review_id_fkey', 'review_id', 'weekly_reviews'>]
      >
      weekly_reviews: Table<
        WeeklyReviewRow,
        | 'id'
        | 'user_id'
        | 'created_at'
        | 'signals'
        | 'summary'
        | 'discarded'
        | 'model'
        | 'input_tokens'
        | 'output_tokens'
        | 'commentary'
      >
      health_daily: Table<HealthDailyRow, 'user_id' | 'updated_at'>
      health_sleep: Table<
        HealthSleepRow,
        | 'user_id'
        | 'deep_h'
        | 'core_h'
        | 'rem_h'
        | 'awake_h'
        | 'in_bed_h'
        | 'sleep_start'
        | 'sleep_end'
        | 'updated_at'
      >
      health_workouts: Table<
        HealthWorkoutRow,
        'user_id' | 'avg_hr' | 'max_hr' | 'distance_km' | 'updated_at'
      >
      health_syncs: Table<
        HealthSyncRow,
        | 'id'
        | 'user_id'
        | 'received_at'
        | 'automation'
        | 'days'
        | 'nights'
        | 'workouts'
        | 'weigh_ins'
        | 'ignored'
      >
      program_versions: Table<
        ProgramVersionRow,
        'id' | 'user_id' | 'is_active' | 'source_proposal_id' | 'note' | 'created_at',
        [Rel<'program_versions_source_proposal_id_fkey', 'source_proposal_id', 'proposals'>]
      >
      program_days: Table<
        ProgramDayRow,
        'id' | 'user_id' | 'warmup' | 'cooldown',
        [Rel<'program_days_program_version_id_fkey', 'program_version_id', 'program_versions'>]
      >
      program_exercises: Table<
        ProgramExerciseRow,
        'id' | 'user_id' | 'note' | 'target_load_kg',
        [
          Rel<'program_exercises_exercise_id_fkey', 'exercise_id', 'exercises'>,
          Rel<'program_exercises_program_day_id_fkey', 'program_day_id', 'program_days'>,
        ]
      >
      sessions: Table<
        SessionRow,
        'id' | 'user_id' | 'program_day_id' | 'status' | 'skip_reason' | 'created_at',
        [Rel<'sessions_program_day_id_fkey', 'program_day_id', 'program_days'>]
      >
      session_sets: Table<
        SessionSetRow,
        'id' | 'user_id' | 'load_kg' | 'performed_at',
        [
          Rel<'session_sets_exercise_id_fkey', 'exercise_id', 'exercises'>,
          Rel<'session_sets_session_id_fkey', 'session_id', 'sessions'>,
        ]
      >
      nutrition_days: Table<
        NutritionDayRow,
        | 'id'
        | 'user_id'
        | 'entries'
        | 'protein_g'
        | 'target_met'
        | 'deviation_declared'
        | 'created_at'
      >
      measurements: Table<
        MeasurementRow,
        'id' | 'user_id' | 'arm_cm' | 'thigh_cm' | 'chest_cm' | 'created_at'
      >
      weigh_ins: Table<WeighInRow, 'id' | 'user_id' | 'created_at'>
      tape_measurements: Table<
        TapeMeasurementRow,
        'id' | 'user_id' | 'waist_cm' | 'arm_cm' | 'thigh_cm' | 'chest_cm' | 'created_at'
      >
      chat_messages: Table<
        ChatMessageRow,
        'id' | 'user_id' | 'proposal_id' | 'created_at',
        [Rel<'chat_messages_proposal_id_fkey', 'proposal_id', 'proposals'>]
      >
    }
    Views: { [_ in never]: never }
    Functions: {
      /** Accepte une proposition : nouvelle version du programme, ou nouvelle cible de protéines. */
      accept_proposal: { Args: { p_proposal_id: string }; Returns: string | null }
    }
    Enums: {
      session_status: SessionStatus
      proposal_status: ProposalStatus
    }
    CompositeTypes: { [_ in never]: never }
  }
}

type PublicTables = Database['public']['Tables']

export type Tables<T extends keyof PublicTables> = PublicTables[T]['Row']
export type TablesInsert<T extends keyof PublicTables> = PublicTables[T]['Insert']
export type TablesUpdate<T extends keyof PublicTables> = PublicTables[T]['Update']
