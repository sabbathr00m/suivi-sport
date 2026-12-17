import { formatNumber, formatSigned } from '../../lib/format'

/**
 * Explication de chaque chiffre affiché (item 8, 11/12/2026) : un texte par sujet, quel que soit
 * l'écran qui le montre (Aujourd'hui, Parcourir, Bilan). Les seuils cités sont ceux de
 * src/lib/domain, vérifiés par tests/features/explain/explanations.test.ts, comme l'absence d'avis
 * médical, de calories et de mot de douleur (garde-fous du serveur, api/_lib/guards.ts).
 */

/** Les chiffres expliqués, nommés en français comme les pages de détail. */
export type StatTopic =
  | 'seances-semaine'
  | 'charges'
  | 'proteines-jour'
  | 'proteines-semaine'
  | 'sommeil'
  | 'phases-sommeil'
  | 'horaires-sommeil'
  | 'recuperation'
  | 'frequence-repos'
  | 'variabilite'
  | 'vo2max'
  | 'pas'
  | 'distance'
  | 'minutes-exercice'
  | 'heures-debout'
  | 'etages'
  | 'poids'
  | 'tour-de-taille'
  | 'mensurations'

export type Explanation = {
  /** Titre de la feuille, du bouton « Comprendre : … » et de la question au coach. */
  label: string
  /** Ce que c'est. */
  what: string
  /** Comment le lire. */
  reading: string
  /** Ce qui le fait bouger. */
  levers: string
  /** Question proposée au coach par « Demander au coach », jamais envoyée d'office. */
  question: string
}

/**
 * Les textes joignent chaque nombre à son unité par une espace insécable (« 7 h », « 80 % ») :
 * une unité ne commence jamais une ligne, comme avec formatHourMinute et formatCount.
 */
export const EXPLANATIONS: Record<StatTopic, Explanation> = {
  'seances-semaine': {
    label: 'Séances de la semaine',
    what: 'Les séances du programme faites dans la semaine, du lundi au dimanche, face à l’objectif de cette semaine-là.',
    reading:
      'L’objectif monte par paliers : 2 séances en semaines 1 et 2, 3 en semaines 3 et 4, puis autant que de séances au programme. Une séance compte dès sa première série, quel que soit le jour ; deux le même jour n’en font qu’une.',
    levers:
      'Le compte monte à chaque jour de séance et repart de zéro chaque lundi ; dans le bilan, moins de 75 % des séances prévues sur deux semaines complètes font un point d’attention.',
    question: 'Comment tenir mon objectif de séances chaque semaine ?',
  },
  charges: {
    label: 'Charges',
    what: 'La charge de travail de chaque exercice, en kilos ; pour les haltères, c’est le poids d’un seul haltère.',
    reading:
      'Sur Aujourd’hui, c’est la charge proposée pour la séance, avec l’écart à la dernière fois ; dans Parcourir, chaque point de la courbe est la série la plus lourde d’une séance.',
    levers:
      'Elle passe au palier suivant dès qu’une séance est validée, toutes ses séries au haut de la fourchette : la charge possible juste au-dessus pour votre haltère, 2,5 kg de plus sinon. D’ici là, elle reste la même et vous gagnez des répétitions, sauf si vous acceptez un ajustement proposé par le bilan. Trois séances de suite à la même charge, sans valider ni gagner de répétitions, font un point d’attention dans le bilan, qui peut alors proposer de redescendre un peu pour repartir.',
    question: 'Comment faire progresser mes charges dans les prochaines séances ?',
  },
  'proteines-jour': {
    label: 'Protéines du jour',
    what: 'Le total des protéines saisies aujourd’hui, face à votre cible.',
    reading: 'Le point sur l’anneau marque le plancher de 100 g : votre cible ne descend jamais en dessous.',
    levers:
      'Avec la musculation, manger assez de protéines aide à garder le muscle pendant la perte de poids, et elles calent bien. C’est le total de la journée qui compte le plus ; le répartir sur trois ou quatre repas aide aussi.',
    question: 'Comment atteindre ma cible de protéines aujourd’hui ?',
  },
  'proteines-semaine': {
    label: 'Jours à la cible',
    what: 'Le nombre de jours où le total de vos protéines a atteint la cible.',
    reading:
      'Dans le détail, il porte sur les 7 derniers jours, les jours sous la cible en retrait ; dans le bilan, sur les jours saisis de sa semaine, car un jour sans saisie n’est ni réussi ni manqué.',
    levers:
      'Dès 3 jours sous la cible dans la semaine, le bilan en fait un point d’attention. La régularité compte plus qu’un gros jour : vos repas récurrents aident à atteindre la cible chaque jour.',
    question: 'Comment atteindre ma cible de protéines plus souvent ?',
  },
  sommeil: {
    label: 'Sommeil',
    what: 'Le temps passé endormi, éveils exclus, mesuré par la montre ; une nuit porte la date du jour du réveil.',
    reading:
      'L’objectif est de 7 h par nuit en moyenne, et une nuit sous 6 h compte comme courte. Sur Aujourd’hui, la nuit est comparée à votre moyenne des 7 nuits d’avant ; dans le bilan, une moyenne sous 7 h ou 3 nuits courtes font un point d’attention.',
    levers:
      'Le sommeil aide à récupérer de l’entraînement et à régler l’appétit : des nuits courtes rendent la perte de gras plus difficile. Des horaires réguliers, une chambre fraîche et sombre, moins d’écrans et d’alcool le soir, et pas de café après le début d’après-midi l’allongent et l’améliorent.',
    question: 'Mon sommeil suffit-il pour bien récupérer et perdre du gras ?',
  },
  'phases-sommeil': {
    label: 'Phases du sommeil',
    what: 'La montre estime vos phases à partir de ses capteurs : éveil, paradoxal (le sommeil des rêves), léger et profond ; c’est une estimation, moins précise qu’une mesure en laboratoire.',
    reading:
      'Une nuit enchaîne des cycles d’environ 90 minutes : le léger occupe souvent la moitié du temps ou plus, le profond domine en début de nuit, le paradoxal vers le matin, et quelques minutes d’éveil sont normales.',
    levers:
      'Jugez une nuit sur sa durée et sa régularité plutôt que sur une phase. Une nuit écourtée réduit surtout le paradoxal, concentré en fin de nuit, et l’alcool le perturbe.',
    question: 'Que disent mes phases de sommeil de ma nuit ?',
  },
  'horaires-sommeil': {
    label: 'Horaires de sommeil',
    what: 'Vos heures moyennes d’endormissement (Coucher) et de réveil (Lever) sur la période, d’après la montre.',
    reading:
      'Ce sont des moyennes : elles montrent votre rythme habituel, pas sa régularité d’un jour à l’autre. Un coucher qui recule sans lever plus tard raccourcit la nuit.',
    levers:
      'Des horaires réguliers, week-end compris, et la lumière du jour le matin aident à caler ce rythme ; les écrans et les repas tardifs le décalent.',
    question: 'Mes horaires de sommeil m’aident-ils à bien récupérer ?',
  },
  recuperation: {
    label: 'Récupération',
    what: 'Un état du jour tiré de trois repères : la nuit dernière, puis votre fréquence au repos et votre variabilité des 3 derniers jours, comparées à votre habitude (la médiane des 28 jours d’avant).',
    reading:
      'Il passe à « Moins bonne » dès qu’un repère décroche : nuit de moins de 6 h, fréquence au repos d’au moins 5 bpm au-dessus de l’habitude, ou variabilité à 80 % de l’habitude ou moins. C’est un repère pour doser l’entraînement, pas un avis sur votre santé.',
    levers:
      'Une bonne nuit et des journées plus calmes le ramènent à « Bonne », souvent en quelques jours ; une séance très dure, une nuit courte ou l’alcool peuvent le faire passer à « Moins bonne » un jour ou deux.',
    question: 'Comment adapter ma prochaine séance à ma récupération ?',
  },
  'frequence-repos': {
    label: 'Fréquence au repos',
    what: 'Les battements du cœur par minute quand vous êtes au calme, estimés par la montre au fil de la journée.',
    reading:
      'Elle se lit face à votre habitude, la médiane des 28 jours précédents, qui demande deux semaines de mesures. Quelques battements d’écart sont normaux ; 5 bpm ou plus au-dessus de l’habitude signalent une récupération moins bonne, pas un problème de santé.',
    levers:
      'Une nuit courte, une séance intense, l’alcool, la chaleur ou le stress la font monter ; l’endurance régulière la fait baisser doucement, sur des semaines.',
    question: 'Quelles habitudes font baisser ma fréquence au repos ?',
  },
  variabilite: {
    label: 'Variabilité cardiaque',
    what: 'Les petites variations de durée d’un battement du cœur à l’autre, en millisecondes, que la montre relève plusieurs fois par jour au repos.',
    reading:
      'Elle est très personnelle et change beaucoup d’un jour à l’autre : comparez-la seulement à votre habitude, la médiane des 28 jours précédents. À 80 % de l’habitude ou moins, elle signale une récupération moins bonne, pas un problème de santé.',
    levers:
      'Une nuit courte, une séance dure, l’alcool ou le stress la font baisser ; le repos, un sommeil régulier et l’entraînement régulier la font remonter.',
    question: 'Quelles habitudes font remonter ma variabilité cardiaque ?',
  },
  vo2max: {
    label: 'Forme cardio (VO2 max)',
    what: 'Une estimation de la quantité maximale d’oxygène que votre corps peut utiliser à l’effort, en millilitres par kilo et par minute.',
    reading:
      'La montre la calcule pendant des marches rapides, des courses ou des randonnées en extérieur, d’où des mesures espacées : regardez l’écart sur 8 semaines plutôt qu’une mesure isolée.',
    levers:
      'Elle monte avec l’endurance (marche rapide en côte, vélo, cardio) et quand le poids baisse, puisqu’elle se rapporte au kilo ; elle baisse quand l’activité cardio diminue.',
    question: 'Comment faire progresser ma VO2 max ?',
  },
  pas: {
    label: 'Pas',
    what: 'Les pas de la journée, comptés par la montre et l’iPhone et réunis par Apple Santé.',
    // « 8 000 » groupé d'une espace insécable, comme formatCount.
    reading:
      'L’objectif est de 8 000 pas par jour ; la journée en cours n’étant pas finie, les moyennes ne comptent que les journées finies.',
    levers:
      'Marcher fait dépenser de l’énergie sans gêner la récupération de la musculation. Les trajets à pied, les escaliers et une marche après les repas les font monter.',
    question: 'Comment marcher davantage au quotidien ?',
  },
  distance: {
    label: 'Distance',
    what: 'La distance parcourue à pied ou en courant dans la journée, estimée par la montre et l’iPhone à partir de vos pas.',
    reading: 'C’est celle de la dernière journée reçue, nommée au-dessus des tuiles ; le vélo n’y compte pas.',
    levers: 'Elle suit vos pas : les trajets à pied, la marche rapide et la course la font monter.',
    question: 'Comment ajouter de la marche à mes trajets ?',
  },
  'minutes-exercice': {
    label: 'Minutes d’exercice',
    what: 'Les minutes où la montre vous juge actif à une intensité au moins égale à celle d’une marche rapide, d’après votre cœur et vos mouvements.',
    reading:
      'Le repère courant est de 30 minutes par jour, celui de l’anneau vert d’Apple ; le chiffre est celui de la dernière journée reçue.',
    levers:
      'La marche rapide, le vélo et le cardio les font monter le plus sûrement ; une séance de musculation en apporte selon son intensité.',
    question: 'Comment ajouter des minutes d’exercice à ma semaine sans gêner ma récupération ?',
  },
  'heures-debout': {
    label: 'Heures debout',
    what: 'Le nombre d’heures de la journée où vous vous êtes levé et avez bougé au moins une minute, l’anneau bleu d’Apple.',
    reading:
      'Le repère courant est de 12 heures ; il ne mesure pas l’effort, seulement le fait de couper les longues périodes assises.',
    levers: 'Se lever quelques minutes chaque heure, pour une pause, un trajet ou un appel debout, le fait monter.',
    question: 'Comment passer moins de temps assis dans la journée ?',
  },
  etages: {
    label: 'Étages montés',
    what: 'Le nombre d’étages montés à pied, environ 3 mètres de dénivelé chacun, détectés par le baromètre de la montre ou de l’iPhone.',
    reading: 'Seule la montée compte, pas la descente ; le chiffre est celui de la dernière journée reçue.',
    levers: 'Les escaliers et les côtes le font monter ; l’ascenseur ne compte pas.',
    question: 'Comment profiter des escaliers pour bouger davantage ?',
  },
  poids: {
    label: 'Poids',
    // Deux pesées par jour (item 9, 11/12/2026) : la règle du matin de src/lib/domain/weight.ts.
    what: 'Votre poids du matin : la première pesée de la balance avant midi, ou votre dernière saisie à la main de la matinée ; celui du soir, souvent plus haut après les repas et les boissons, s’affiche pour information.',
    // « −0,1 » avec le vrai signe moins, comme formatSigned.
    reading:
      'D’un jour à l’autre, il varie de quelques centaines de grammes à 1 ou 2 kg avec l’eau, le sel, les réserves de glucides et le transit : c’est la tendance qui compte. La tendance est la pente de la moyenne glissante sur 7 jours de vos poids du matin, sur 3 semaines, en kilos par semaine ; au-dessus de −0,1 kg par semaine, le bilan signale un plateau.',
    levers:
      'Sur des semaines, il baisse quand vous dépensez plus d’énergie que vous n’en mangez ; le rythme réaliste est de 0,5 à 1 % du poids par semaine, pour perdre du gras en gardant le muscle.',
    question: 'Que dit l’évolution de mon poids de ma perte de gras ?',
  },
  'tour-de-taille': {
    label: 'Tour de taille',
    what: 'Votre tour de taille au mètre ruban, mesuré toujours au même endroit et au même moment, par exemple le matin au niveau du nombril, debout et ventre relâché.',
    reading:
      'Il dit mieux que le poids d’où vient la perte : s’il baisse alors que le poids stagne, vous perdez sans doute du gras en gardant votre muscle. D’une mesure à l’autre, il peut varier d’un demi-centimètre à un centimètre : l’écart se lit sur 4 semaines.',
    levers:
      'Il baisse avec la perte de gras, notamment au ventre ; en reprise de musculation, il peut baisser plus vite que le poids.',
    question: 'Que dit mon tour de taille de ma perte de gras ?',
  },
  mensurations: {
    label: 'Mensurations',
    what: 'Vos tours de bras, de cuisse et de poitrine, relevés au mètre ruban lors d’une mesure.',
    reading:
      'En perte de poids, les voir tenir alors que la taille diminue est bon signe : le muscle reste pendant que le gras part. Mesurez au même endroit et au repos, jamais juste après une séance, où la congestion fausse la mesure.',
    levers: 'Ils bougent lentement, sur des semaines : la musculation les soutient, la perte de gras les affine.',
    question: 'Que disent mes mensurations de mon muscle ?',
  },
}

/**
 * Question proposée au coach : le chiffre affiché, quand l'écran en transmet un, puis la question
 * du sujet (« Distance : 4,2 km aujourd’hui. Comment… ? »). Seuls les chiffres que le coach ne
 * reçoit pas dans ses données sont transmis (VO2 max, phases et horaires du sommeil, activité du
 * jour) ; ailleurs, la question seule suffit. Le chiffre garde sa minuscule après « Titre : ».
 */
export function coachDraft(topic: StatTopic, shown: string | null): string {
  const { label, question } = EXPLANATIONS[topic]
  const figure = shown?.trim().replace(/[.\s]+$/, '') ?? ''
  return figure ? `${label} : ${figure}. ${question}` : question
}

/**
 * Chiffre transmis pour la VO2 max, le même au détail Cœur et au Bilan : la dernière mesure, avec
 * son unité, et l'écart sur 8 semaines quand il est connu (« 41,2 ml/kg/min, +0,8 en 8 semaines »).
 * Espaces insécables devant les unités, comme dans les textes ci-dessus.
 */
export function vo2maxShown(last: number, delta8Weeks: number | null): string {
  return `${formatNumber(last, 1)}\u00a0ml/kg/min${delta8Weeks === null ? '' : `, ${formatSigned(delta8Weeks, 1)} en 8\u00a0semaines`}`
}
