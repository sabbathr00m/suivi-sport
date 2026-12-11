# Conception — Raccord Apple Santé

**Date :** 29 novembre 2026
**Auteur :** Brayan (conception avec Claude)
**Statut :** validée par Brayan le 29 novembre 2026, implémentée et mise en ligne le même jour
**Spec de référence :** `docs/superpowers/specs/2026-11-16-app-suivi-sport-design.md`. Cette conception renverse son non-objectif « Pas de synchronisation avec Apple Santé » (§3).
**Prérequis :** le plan IA (`docs/superpowers/plans/2026-11-16-app-suivi-sport-ia.md`), fusionné dans `master` le 29 novembre 2026 (commit `7647424`). Cette conception s'appuie sur son code final : signaux, bilan hebdomadaire, garde-fous, expiration des propositions.

---

## 1. Intention et pourquoi

Aujourd'hui, l'app ne connaît que ce que Brayan saisit : ses séries, ses protéines, une pesée par semaine. Son Apple Watch mesure chaque jour bien davantage : les pas, le sommeil (il la porte la nuit), la fréquence cardiaque au repos, la variabilité cardiaque, la forme cardio.

Brayan veut que ces mesures arrivent seules dans l'app, « pour avoir de la vraie data à analyser par IA ». À ses yeux, « la valeur de la data serait bien meilleure avec toutes les informations que mon Apple Watch récolte ».

Le raccord prolonge l'intention de la spec (§1) : la valeur est dans le croisement des données. Une stagnation au développé couché ne se lit pas de la même façon après une semaine de nuits de six heures. Un poids qui stagne non plus, selon qu'il marche 5 000 ou 10 000 pas par jour.

## 2. Objectifs

- Les mesures de la montre arrivent dans l'app sans saisie ni geste quotidien, une fois le réglage initial fait.
- Tout ce que la montre mesure et qui sert l'entraînement ou la perte de poids est récupéré. Un noyau est interprété dès cette version (§7.1).
- Le bilan hebdomadaire affiche les pas, le sommeil, la fréquence cardiaque au repos, la variabilité et la forme cardio, face aux repères de Brayan.
- L'IA s'en sert comme contexte de ses propositions et rédige chaque semaine un court commentaire, chiffres à l'appui.
- L'historique déjà présent dans Apple Santé est importé une fois.
- Une synchronisation arrêtée se voit tout de suite, et le bilan n'interprète jamais un trou comme une mesure.

## 3. Non-objectifs

- **Pas de calories :** ni énergie active (l'anneau Bouger), ni énergie au repos, ni calories des entraînements (spec §3 et §7.3).
- **Pas de données médicales :** ECG, notifications de rythme irrégulier, oxygène sanguin, température du poignet, fréquence respiratoire, perturbations respiratoires. L'app ne donne aucun avis médical (spec §10), et ces mesures ne disent rien de l'entraînement.
- **Pas de poids venu d'Apple Santé :** sans balance connectée, la pesée hebdomadaire reste manuelle. *Révisé le 11 décembre 2026 : Brayan a maintenant une balance qui écrit dans Apple Santé. Le poids arrive pesée par pesée, avec son heure, par une automatisation « Pesées » de Health Auto Export (données non résumées, plage « Default », un envoi toutes les heures, seule la mesure du poids) ; la saisie à la main reste possible. Le poids du matin fait foi (spec du 16 novembre 2026, §7, décision 7). Le Raccourci lance aussi « Pesées », en premier (§8), et une automatisation « Pesées (rattrapage) », aux mêmes réglages sur la plage « Previous 7 Days », renvoie une fois par jour les pesées des 7 jours précédents : une pesée restée sur l'iPhone au-delà du lendemain arrive quand même, et une pesée déjà reçue n'est pas dupliquée (une pesée par instant).*
- **Pas d'écriture vers Apple Santé :** les données vont de la montre vers l'app, jamais dans l'autre sens.
- **Pas de nouvelle sorte de proposition.** Un objectif de pas réglable par le bilan a été envisagé puis remis à plus tard (§6.2).
- **Pas d'écran de courbes santé :** l'app Santé les affiche déjà. L'app de suivi, elle, croise les données.
- **Des séances indépendantes de la montre :** elles restent connues par les séries saisies.

## 4. Anti-objectifs

Ce qui ferait échouer le raccord même si tout fonctionne techniquement :

- **Une synchronisation morte qui passe inaperçue.** Le bilan lirait des jours vides comme de l'inactivité. Un jour sans mesure n'est jamais un zéro, et l'âge de la dernière synchronisation s'affiche.
- **Un geste de plus chaque jour.** Si Brayan doit lancer l'envoi à la main, le raccord a échoué. Seul le réglage initial est manuel.
- **Un commentaire générique.** « Pensez à bien dormir » se lit partout (spec §4). Chaque phrase du commentaire cite un chiffre, sinon le code l'écarte.
- **Un glissement vers le médical.** Une fréquence cardiaque au repos en hausse se lit comme une récupération moins bonne, jamais comme un symptôme.
- **Une fuite de données de santé.** L'adresse de réception exige un jeton secret, et aucun journal ne contient de valeur mesurée.
- **La perte de l'historique** (spec §4). Un envoi réécrit des jours, il n'efface rien.

## 5. Contraintes

| Contrainte | Origine |
|---|---|
| Aucune API web ne donne accès à Apple Santé : c'est une app de l'iPhone qui doit envoyer les données | Apple |
| Les données Santé sont illisibles tant que l'iPhone est verrouillé (erreur « Protected health data is inaccessible ») : un envoi ne part que téléphone déverrouillé | Protection des données d'iOS |
| La clé API Anthropic ne quitte pas le serveur ; les nouveaux secrets non plus | Spec §5 |
| L'IA ne reçoit que des signaux et des chiffres calculés de façon déterministe, jamais les données brutes | Spec §9 |
| Pas de suivi calorique | Spec §3 |
| Supabase en offre gratuite : 500 Mo de base, mise en pause après une semaine sans activité | Hébergement gratuit (spec §5) |
| Corps de requête limité à 4,5 Mo par appel de fonction Vercel | Vercel |
| L'envoi vers un serveur exige Health Auto Export Premium : 1,99 €/mois, 7,99 €/an ou 29,99 € à vie, après 7 jours d'essai (App Store France, novembre 2026) | Choix du transport (§6.1) |
| Rien n'est codé avant la fusion du plan IA dans `master` (faite le 29 novembre 2026) | Séquencement des chantiers |

---

## 6. Approches

### 6.1 Transport des données

| Approche | Verdict |
|---|---|
| **A. Health Auto Export → fonction Vercel → Supabase.** Une app iOS lit Apple Santé et envoie un JSON documenté à notre adresse, avec un en-tête `Authorization: Bearer`. | **Retenue par Brayan.** Dix minutes de réglage, chaque mesure se coche, le sommeil arrive résumé par nuit et les entraînements avec leur fréquence cardiaque, l'import de l'historique est intégré. Les données vont directement de l'iPhone à notre serveur : « Données non collectées » sur l'App Store, et selon la politique de confidentialité, tout le traitement se fait sur l'appareil. Coût : l'abonnement. Risque : dépendre d'une app tierce, d'où un format interne indépendant du sien (§9.2). |
| B. Raccourci construit à la main → fonction Vercel | Écartée, gardée comme repli. Gratuite, mais il faut monter soi-même une quarantaine d'actions sur l'iPhone : un fichier de raccourci ne se signe que sur un Mac, et Brayan est sous Windows. Les pas enregistrés à la fois par l'iPhone et la montre sont comptés deux fois, la lecture des entraînements est incertaine, l'import de l'historique est lent. |
| C. App iPhone à nous, via HealthKit | Écartée par la spec (§6, approche D) : compte développeur à 99 €/an, ou nouvelle signature tous les 7 jours. |
| D. Export complet de l'app Santé, déposé dans l'app chaque semaine | Écartée : un rituel hebdomadaire, contraire à l'objectif. |

### 6.2 Usage dans le bilan

| Option | Verdict |
|---|---|
| 1. Chiffres de la semaine, et contexte des propositions de l'IA | **Retenue par Brayan.** |
| 2. En plus, un commentaire de la semaine rédigé par l'IA | **Retenue par Brayan.** L'IA tourne alors chaque semaine, et plus seulement quand un signal se déclenche : quelques centimes par bilan, l'ordre de grandeur prévu par le plan IA. |
| 3. En plus, un objectif de pas que le bilan peut proposer de relever entre 8 000 et 10 000 | Remise à plus tard. Elle ne sert que si Brayan atteint déjà son objectif. À reconsidérer si les commentaires montrent souvent un poids qui stagne malgré assez de pas. |

---

## 7. Décisions de conception

Prises avec Brayan :

1. **Tout récupérer, interpréter un noyau.** Brayan veut « toutes les informations » de la montre. Le tri du §7.1 est ma proposition ; il ne l'a pas contesté.
2. **Calories exclues**, comme dans la spec. **Données médicales exclues** : ma proposition, non contestée.
3. **Transport : Health Auto Export**, offre Premium.
4. **Bilan : chiffres, contexte et commentaire hebdomadaire.** Pas d'objectif de pas réglable pour l'instant.
5. **Sommeil : oui**, Brayan porte sa montre la nuit. **Entraînements de la montre : prévus sans en dépendre**, il n'en a jamais enregistré.
6. **Poids : manuel**, il n'a pas de balance connectée. *Révisé le 11 décembre 2026 : il en a une ; le poids arrive d'Apple Santé, deux pesées par jour (§3).*

### 7.1 Le tri des mesures

| Mesure | Usage |
|---|---|
| Pas | **Interprétés :** moyenne de la semaine face aux 8 000 pas du programme (`docs/programme-muscu-4j.md`, bas de la fourchette 8 000-10 000) |
| Sommeil : durée et phases, par nuit | **Interprété :** nuits courtes |
| Fréquence cardiaque au repos | **Interprétée :** écart à la référence des 4 semaines précédentes |
| Variabilité cardiaque | **Interprétée :** écart à la référence des 4 semaines précédentes |
| Forme cardio (VO2 max) | **Affichée :** évolution sur 8 semaines, quand la montre en relève (en général pendant une marche ou une course en extérieur enregistrée) |
| Entraînements de la montre | **Affichés :** activités de la semaine, nombre et durée par type |
| Distance marchée ou courue, étages montés, minutes d'exercice, heures debout, récupération cardiaque | **Stockées**, sans interprétation pour l'instant |
| Calories, données médicales, toute autre mesure | **Ignorées par le serveur**, même si l'app les envoie |

---

## 8. Parcours

**Réglage initial, une seule fois, guidé pas à pas.** Brayan installe Health Auto Export, y colle l'adresse de réception et le jeton, coche les mesures et crée une automatisation iOS. Il lance ensuite l'import de l'historique. L'essai gratuit de 7 jours ne démarre qu'une fois la réception en ligne : il sert à vérifier les chiffres avant de payer (§11).

**Au quotidien, rien.** Health Auto Export envoie les 7 derniers jours en arrière-plan quand l'iPhone est déverrouillé, au mieux toutes les six heures. Pour ne pas dépendre de ce « au mieux », une automatisation de l'app Raccourcis lance aussi l'envoi, sans confirmation, à l'ouverture d'une app que Brayan utilise chaque jour (il la choisit au réglage). *Révisé le 11 décembre 2026 : « Previous 7 Days » s'arrête à la veille, donc rien de la journée en cours n'arrivait. Une autre automatisation de mesures, « Mesures du jour », envoie au mieux toutes les heures la veille et la journée en cours (plage « Default ») : les pas et l'activité du jour arrivent dans la journée, et la carte Pas d'Aujourd'hui donne l'heure de l'envoi d'où viennent ses pas. Elle ne porte pas le sommeil : les nuits arrivent toujours par « Mesures », qui reste sur les 7 jours précédents et rattrape les jours manqués. Le Raccourci lance d'abord « Pesées », puis « Mesures du jour » avant les deux autres, pour que « Mesures » écrive en dernier les journées finies.*

**Le bilan du lundi.** Les chiffres de la semaine gagnent des lignes santé, la date de la dernière synchronisation et le commentaire de l'IA. Si rien n'est arrivé depuis minuit, la veille est incomplète : le bilan le dit et attend avant d'interroger l'IA, avec un bouton pour l'établir sans attendre. Après 48 h sans aucun envoi, il n'attend plus et s'établit avec un avertissement (§9.5).

```
Bilan
Du 23/11 au 29/11
Séances réalisées : 4 sur 4
Cible protéines atteinte : 5 jours sur 7 saisis
Poids moyen : 84,2 kg · tendance −0,4 kg / semaine
Tour de taille : 92 cm (−1,5 cm en 4 semaines)
Pas : 7 450 par jour (objectif 8 000) · 3 jours sur 7 au-dessus
Sommeil : 6 h 40 par nuit · 2 nuits sous 6 h
Fréquence cardiaque au repos : 61 bpm (d'habitude 56)
Variabilité cardiaque : 38 ms (d'habitude 45)
Forme cardio : 41,2 (+0,8 en 8 semaines)
Activités de la montre : 2 marches, 1 h 35
Montre synchronisée le 30/11 à 08:12

Lecture de la semaine
Vos pas ont reculé de 9 100 à 7 450 par jour, alors que votre poids baisse
toujours de 0,4 kg par semaine.
Deux nuits sous 6 h et une fréquence cardiaque au repos de 61 bpm, contre 56
d'habitude : la récupération a été moins bonne cette semaine.

Points d'attention
…
Propositions
…
```

---

## 9. Architecture

### 9.1 Flux

```
Apple Watch → Santé (iPhone) → Health Auto Export
  → POST https://suivi-sport-beta.vercel.app/api/health
    (Authorization: Bearer <jeton>)
    → vérifie le jeton → valide → traduit → filtre → écrit (upsert)
      → Supabase : health_daily, health_sleep, health_workouts, health_syncs

App (bilan) → lit ces tables sous RLS → calcule chiffres et signaux
  → /api/review → modèle
```

### 9.2 Réception : `api/health.ts`

- **Authentification.** En-tête `Authorization: Bearer <jeton>`, comparé à `HEALTH_INGEST_TOKEN` en temps constant : `timingSafeEqual` sur les empreintes SHA-256 des deux valeurs. Sans jeton valide, la réponse est 401 avant toute lecture du corps. Si la variable manque côté serveur, tout est refusé et l'incident journalisé.
- **Écriture sans session.** Health Auto Export n'a pas de session Supabase. La fonction écrit donc avec la clé secrète du projet (`SUPABASE_SECRET_KEY`, côté serveur uniquement), au nom de `HEALTH_USER_ID`. C'est le seul endroit de l'app qui contourne la RLS.
- **Traduction.** Un adaptateur pur, `fromHealthAutoExport(payload)`, transforme le JSON de Health Auto Export en lignes de notre modèle (§9.3). Seules les mesures de la liste blanche passent ; les autres sont comptées par nom dans `ignored`. Les champs de calories des entraînements ne sont jamais lus. Si Health Auto Export disparaît, un autre émetteur, comme le raccourci du repli B, n'aura qu'à produire notre format : la base ne change pas.
- **Idempotence par jour.** Les écritures sont des upserts sur `(user_id, day, metric)`, `(user_id, night)` et `(user_id, external_id)`. Recevoir deux fois le même envoi laisse la base identique. Chaque envoi couvre les 7 derniers jours : un jour manqué se rattrape au suivant, et la journée en cours, encore partielle, est corrigée par l'envoi suivant. *Révisé le 11 décembre 2026 : la journée en cours arrive par « Mesures du jour », au mieux toutes les heures. Chaque envoi remplace la valeur partielle du précédent, et `updated_at`, réécrit à chaque envoi, donne l'heure de fraîcheur affichée sur la carte Pas d'Aujourd'hui et transmise au coach.*
- **Rien n'est effacé.** Un entraînement supprimé dans Santé reste en base : un envoi découpé en lots ne dit pas quelle période il couvre entièrement.
- **Journal.** Chaque envoi accepté ajoute une ligne à `health_syncs` : l'heure, le nom de l'automatisation (en-tête `automation-name`), le nombre de lignes écrites, les mesures ignorées. Aucune valeur mesurée n'est journalisée, ni en base ni dans les logs Vercel.
- **Réponses.** `200 { received: { days, nights, workouts }, ignored: [...] }` ; `400` si le corps n'a pas la forme attendue ; `401` sans jeton valide ; `405` hors POST.
- **Taille.** Un envoi de 7 jours pèse quelques kilo-octets. Pour l'import de l'historique, l'option « Batch Requests » de Health Auto Export découpe l'envoi en lots, chacun sous la limite de 4,5 Mo de Vercel.

### 9.3 Modèle de données

Migration `0007_sante.sql`, faite uniquement d'ajouts (le numéro 0006 est pris par `0006_expiration_propositions.sql`, du plan IA). Même convention que le schéma existant : `user_id` sur chaque ligne, `default auth.uid()`.

| Table | Clé | Contenu |
|---|---|---|
| `health_daily` | `(user_id, day, metric)` | Une valeur par jour et par mesure : `metric` (texte, limité par un `check` à la liste blanche), `value` (numérique, positif ou nul), `updated_at` |
| `health_sleep` | `(user_id, night)` | Une ligne par nuit, datée du jour du réveil : `asleep_h` (sommeil total), `deep_h`, `core_h`, `rem_h`, `awake_h`, `in_bed_h`, `sleep_start`, `sleep_end`, `updated_at` |
| `health_workouts` | `(user_id, external_id)` | Un entraînement de la montre : `external_id` (identifiant fourni par Health Auto Export), `kind`, `started_at`, `ended_at`, `duration_s`, `avg_hr`, `max_hr`, `distance_km`, `updated_at`. Pas de calories, pas de tracé GPS |
| `health_syncs` | `id` | Journal des envois : `received_at`, `automation`, `days`, `nights`, `workouts`, `ignored` (noms des mesures écartées) |

- **RLS : lecture seule pour le propriétaire.** Une policy `select` pour `authenticated`, et aucune écriture par l'app : seule la clé secrète écrit.
- **La liste blanche est répétée en base.** Le `check` sur `metric` empêche une erreur de code d'y faire entrer une mesure exclue.

Correspondance avec Health Auto Export. Les noms viennent de sa documentation ; ceux marqués « à confirmer » se vérifient sur sa page « Health Metrics » et avec un vrai envoi pendant l'essai :

| Notre clé | Nom Health Auto Export | Unité |
|---|---|---|
| `steps` | `step_count` | nombre |
| `resting_hr` | `resting_heart_rate` | bpm |
| `hrv` | `heart_rate_variability` | ms |
| `vo2max` | `vo2_max` (à confirmer) | mL/(kg·min) |
| `distance_km` | `walking_running_distance` (à confirmer) | km |
| `flights` | `flights_climbed` (à confirmer) | nombre |
| `exercise_min` | `apple_exercise_time` (à confirmer) | min |
| `stand_hours` | `apple_stand_hour` (à confirmer) | nombre |
| `hr_recovery` | récupération cardio (nom à confirmer) | bpm |
| table `health_sleep` | `sleep_analysis`, résumé par jour | heures |
| table `health_workouts` | `workouts`, format v2 | — |

Une même mesure peut arriver en plusieurs valeurs pour un même jour, une par source (iPhone et montre). On garde alors le maximum pour les cumuls (pas, distance, étages, minutes d'exercice, heures debout) et la moyenne pour les autres. C'est une approximation de la déduplication faite par l'app Santé, à vérifier pendant l'essai (§11).

### 9.4 Lecture et calculs dans l'app

Même principe que le plan IA : les calculs sont des fonctions pures dans `src/lib/domain/`, exécutées dans l'app à partir des données lues sous RLS. Le serveur valide et transmet.

- **Lecture.** `fetchReviewData` lit en plus les neuf dernières semaines de `health_daily`, `health_sleep` et `health_workouts`, ainsi que la dernière ligne de `health_syncs` qui a apporté des mesures quotidiennes. Neuf semaines couvrent la semaine du bilan, les quatre semaines de référence et les huit semaines de la forme cardio.
- **Calculs.** Un nouveau module, `src/lib/domain/health.ts`, produit les chiffres santé de la semaine et les signaux santé, ajoutés à ceux de `detectSignals`.
- **Résumé.** `WeekStats` gagne un champ `health`, nul en l'absence de toute donnée de la montre. Il est transmis au modèle comme le reste.

Signaux santé. Ils portent sur la période du bilan, comme `weekStats` : les 7 jours complets qui précèdent son ouverture, puis, depuis le 30/11 (décision de Brayan, « séance suivante »), la dernière semaine complète, du lundi au dimanche. Les seuils sont des constantes exportées et nommées :

| Signal | Se déclenche quand | Constantes |
|---|---|---|
| `low_steps` | la moyenne de la semaine est sous 8 000 pas, sur au moins 5 jours mesurés | `STEPS_TARGET = 8000`, `MIN_MEASURED_DAYS = 5` |
| `short_sleep` | la moyenne est sous 7 h sur au moins 5 nuits, ou au moins 3 nuits font moins de 6 h | `SLEEP_TARGET_HOURS = 7`, `SHORT_NIGHT_HOURS = 6`, `SHORT_NIGHTS = 3` |
| `resting_hr_up` | la moyenne de la semaine dépasse la référence d'au moins 5 bpm | `RESTING_HR_RISE_BPM = 5` |
| `hrv_down` | la moyenne de la semaine est inférieure d'au moins 20 % à la référence | `HRV_DROP_RATIO = 0.8` |

- **Référence :** médiane des 28 jours qui précèdent la période, calculée seulement à partir de 14 valeurs (`BASELINE_DAYS = 28`, `BASELINE_MIN_VALUES = 14`).
- **Jours manquants :** une moyenne ne porte que sur les jours mesurés. Sous le minimum de jours, aucun signal ne se déclenche et la ligne du bilan affiche « données incomplètes ».
- **Forme cardio :** dernière valeur, et écart avec la valeur la plus proche d'il y a 8 semaines, à 7 jours près.

### 9.5 Bilan : commentaire, contexte, garde-fou

- **Quand l'IA est interrogée.** Une fois par semaine, dès que la période contient une donnée : séance, protéines, pesée ou mesure de la montre. Ce n'est plus seulement quand un signal se déclenche. Dans `/api/review`, « rien à interpréter, rien à payer » devient « rien à lire, rien à payer ». Les règles du plan IA restent en place : un seul bilan par semaine, et un premier bilan qui attend une semaine de données (`firstReviewDay`). L'historique importé de la montre ne compte pas dans ce délai : seules les séances, les protéines et les pesées le font partir.
- **Les propositions restent liées aux signaux d'entraînement.** Le modèle ne propose un ajustement que si l'un des quatre signaux du plan IA est présent : stagnation, déficit de protéines, assiduité faible ou poids qui ne baisse plus. Sans aucun d'eux, il ne rédige que le commentaire, et le code écarte toute proposition qu'il produirait quand même (motif `no_trigger_signal`). Un signal santé seul ne justifie donc jamais une proposition : il éclaire et il freine (garde-fou de récupération, plus bas). Raison : l'anti-objectif « un programme qui change trop souvent » (spec §4). Un appel chaque semaine ne doit pas devenir une proposition chaque semaine.
- **Attente de la synchronisation.** Si la dernière synchronisation date d'avant minuit (heure de Paris), la veille est incomplète. Le bilan affiche alors les chiffres, signale l'attente et ne demande rien au modèle, avec un bouton « Établir le bilan sans attendre ». Raison : il n'y a qu'un bilan par semaine, il ne doit pas se faire sur des données à moitié arrivées. Cette attente ne vaut que si la dernière synchronisation a moins de 48 h. Au-delà, la synchronisation est considérée comme arrêtée (essai non suivi d'un achat, app supprimée, jeton changé) : le bilan s'établit sans attendre, avec l'avertissement du §9.6. Il ne reste donc jamais bloqué. *Révisé le 11 décembre 2026 : avec des envois toutes les heures, la règle tient pour les mesures de la journée, car tout envoi de mesures reçu après minuit porte la veille entière (« Mesures » : les 7 jours précédents ; « Mesures du jour » : la veille et aujourd'hui). Elle ne couvrait plus le sommeil : « Mesures du jour » ne le porte pas, et si elle seule avait envoyé depuis minuit, la nuit de samedi à dimanche pouvait manquer au bilan. Tranché le même jour : le bilan attend aussi un envoi d'après minuit qui ne vienne pas de « Mesures du jour » (le nom de l'automatisation part avec chaque envoi, colonne `health_syncs.automation`), sous la même limite de 48 h. Le dernier envoi de toute sorte reste celui qu'on affiche et qui déclenche l'avertissement du §9.6. Si l'automatisation horaire porte un autre nom, ses envois comptent comme ceux de « Mesures » : on revient à la règle d'avant, sans blocage. Autre cas limite accepté : aucun envoi le lundi, puis un bilan ouvert le mardi après un seul envoi de « Mesures du jour ». Il peut alors manquer la fin de journée de dimanche.*
- **Sortie du modèle.** `ReviewOutputSchema` devient `{ commentary, proposals }`, où `commentary` est une liste de 4 phrases au plus.
- **Validation du commentaire, en code.** Une phrase est écartée si elle ne contient aucun chiffre, si `containsMedicalAdvice` la signale, si elle parle de calories ou si elle dépasse 300 caractères. Son motif rejoint `weekly_reviews.discarded`. Les phrases retenues vont dans une nouvelle colonne, `weekly_reviews.commentary`, et se réaffichent sans nouvel appel.
- **Contexte des propositions.** Le message envoyé au modèle gagne les lignes santé de la semaine. Le prompt précise deux règles. Une fréquence cardiaque au repos en hausse ou une variabilité en baisse se lisent seulement comme une récupération moins bonne, jamais comme un symptôme. Et des données incomplètes se signalent, elles ne s'interprètent pas.
- **Garde-fou de récupération, en code.** Tant que l'un des signaux `short_sleep`, `resting_hr_up` ou `hrv_down` est présent, toute proposition qui augmente une charge ou un volume est écartée, avec le motif `poor_recovery`. La progression en séance (+2,5 kg dès une séance validée) n'est pas concernée : elle ne passe pas par le bilan.
- **Affichage.** Les lignes santé s'ajoutent aux chiffres de la semaine, le commentaire forme une section « Lecture de la semaine » placée juste après, et les signaux santé rejoignent les « Points d'attention » (texte dans `reviewText.ts`).

### 9.6 Fraîcheur

- Les chiffres de la semaine se terminent par « Montre synchronisée le … à … ».
- Au-delà de 48 h sans synchronisation, le bilan affiche un avertissement : « La montre n'a rien envoyé depuis N jours ».
- Sans aucune donnée de la montre sur la période, les lignes santé disparaissent et seul l'avertissement reste. Au-delà de 14 jours sans envoi, il devient une ligne discrète : « Montre : aucun envoi depuis le … ». Pas de réglage pour couper le raccord, donc : s'il s'arrête pour de bon, le bilan redevient celui du plan IA, cette ligne en plus.
- Le résumé transmis au modèle indique le nombre de jours de la période sans données de la montre.

### 9.7 Ce que le raccord touche

- **Créés :** `supabase/migrations/0007_sante.sql`, `api/health.ts`, `api/_lib/healthAutoExport.ts` (adaptateur), `src/lib/domain/health.ts`, avec leurs tests.
- **Modifiés, issus du plan IA :** `src/lib/domain/signals.ts`, `src/lib/domain/weeklyReview.ts`, `api/_lib/schemas.ts`, `api/_lib/guards.ts`, `api/_lib/reviewStore.ts`, `api/review.ts`, `src/features/review/reviewApi.ts`, `useWeeklyReview.ts`, `WeeklyReviewPage.tsx`, `reviewText.ts`.
- **Mis à jour :** `src/lib/database.types.ts` (régénéré), `.env.example` (noms des variables seulement).

---

## 10. Sécurité et confidentialité

- **Trois secrets côté serveur.** `HEALTH_INGEST_TOKEN` (32 octets aléatoires), `SUPABASE_SECRET_KEY` et `HEALTH_USER_ID` vivent dans les variables d'environnement Vercel. Aucun n'est préfixé `VITE_` : Vite les inclurait dans le code envoyé au navigateur.
- **Le jeton reste chez Brayan.** Il le génère sur son PC (commande fournie) et le colle lui-même dans Vercel et dans Health Auto Export. Le jeton ne passe par aucune conversation et n'est écrit dans aucun fichier du dépôt.
- **Changer de jeton** revient à remplacer la variable Vercel et l'en-tête dans Health Auto Export.
- **La clé secrète Supabase donne tous les droits sur la base.** Elle ne sert qu'à `api/health.ts`.
- **Alternative écartée :** une fonction SQL `security definer`, appelée avec la clé publique et un jeton haché en base, aurait évité la clé secrète côté Vercel. Mais il aurait fallu décoder le format de Health Auto Export en PL/pgSQL, bien plus difficile à tester que l'adaptateur TypeScript.

## 11. À vérifier pendant l'essai de 7 jours

1. **Les noms et les formes réels des mesures :** la liste `ignored` du journal révèle un nom mal attendu, sans qu'aucune valeur ne soit journalisée.
2. **Les pas :** sur trois jours, les totaux en base égalent ceux de l'app Santé, à 1 % près. Sinon, régler les sources préférées de Health Auto Export sur la seule Apple Watch, puis recomparer.
3. **Le sommeil :** une nuit est bien datée du jour du réveil, et sa durée totale égale celle de l'app Santé.
4. **L'automatisation de Raccourcis** se lance sans confirmation, et l'envoi part.
5. **Supabase** ne se met plus en pause : à constater au fil des semaines.

Après l'essai, Brayan décide de l'achat (7,99 €/an ou 29,99 € à vie). Sans achat, les envois s'arrêtent, et le bilan le signale (§9.6).

## 12. Choix laissés au builder, et mes arbitrages

Arbitrages que je tranche ici pour que l'implémentation ne reste pas bloquée. Ce sont mes choix, pas des décisions de Brayan :

- Le découpage en quatre tables, le `check` de liste blanche et la RLS en lecture seule (§9.3).
- La règle des valeurs multiples : maximum pour les cumuls, moyenne pour le reste (§9.3).
- Les seuils des signaux, la référence en médiane sur 28 jours et le minimum de 14 valeurs (§9.4).
- La lecture sur neuf semaines (§9.4).
- La validation du commentaire et le garde-fou de récupération en code (§9.5).
- Des propositions seulement en présence d'un signal d'entraînement ou de nutrition (§9.5).
- L'attente de la synchronisation, limitée aux envois de moins de 48 h et assortie d'un bouton pour passer outre ; l'avertissement à 48 h, et la ligne discrète au-delà de 14 jours, plutôt qu'un réglage pour couper le raccord (§9.5, §9.6).
- Les réglages de Health Auto Export : plage « Previous 7 Days », données résumées par jour, fréquence de six heures, envoi en lots. *Révisé le 11 décembre 2026 : s'y ajoute « Mesures du jour », avec les mêmes mesures sauf le sommeil, les données résumées par jour, la plage « Default », un envoi toutes les heures et sans envoi en lots. S'y ajoutent aussi « Pesées » (le poids seul, données non résumées, plage « Default », toutes les heures, lancée aussi par le Raccourci) et « Pesées (rattrapage) » (mêmes réglages, plage « Previous 7 Days », une fois par jour).*
- La clé secrète plutôt qu'une fonction SQL (§10), et le journal `health_syncs`.
- Aucun effacement d'entraînement (§9.2).

Laissés entièrement au builder : la formulation exacte des ajouts au prompt, l'organisation des composants et des tests, et le détail du guide de réglage de l'iPhone, à vérifier écran par écran sur la version d'iOS de Brayan.

## 13. Hors champ, à suivre

- **`sessions.status` à `done` :** la montre n'y aide pas tant que Brayan n'enregistre pas d'entraînements, et l'assiduité compte déjà une séance partielle comme faite. La lacune reste en l'état.
- **Objectif de pas réglable** (option 3 du §6.2).
- **Poids venu d'une balance connectée**, si Brayan en achète une. *Fait le 11 décembre 2026 (§3).*
- **Repli B**, le raccourci fait main, si Health Auto Export disparaît.

## 14. Séquencement suggéré

1. Migration `0007_sante.sql` et types régénérés (le plan IA est fusionné).
2. Adaptateur et réception `api/health.ts`, variables d'environnement, déploiement.
3. Réglage de l'iPhone et import de l'historique, par Brayan avec le guide : l'essai démarre.
4. Calculs et signaux santé.
5. Bilan : chiffres santé, commentaire, attente de la synchronisation, garde-fou de récupération.
6. Vérifications de l'essai (§11), puis décision d'achat.
7. Mise à jour du §3 de la spec.

Les étapes 4 et 5 se construisent pendant que les données s'accumulent, durant l'essai.
