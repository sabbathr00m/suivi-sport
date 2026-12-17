# Lot 2 : le programme à la maison — conception

Date : 17 décembre 2026. Branche : `claude/project-thread-eruh9w` (contient la production, 96fed50).
Plan d'ensemble et proposition lisible par Brayan : doc « Suivi Sport : 13 souhaits, état des lieux et
plan par lots », section « Lot 2 ».

## 1. Intention

Brayan quitte la salle et s'entraîne chez lui avec **un seul haltère réglable** et le poids du corps
(souhait 12, réponse du 11/12 : « pour remplacer la salle »). Le programme actuel (version 1, 20
exercices dont 15 sur machine ou poulie) devient inutilisable. Son but reste de perdre du gras en
gardant, voire en gagnant, du muscle : une recomposition (souhait 10). Il veut aussi un échauffement,
de la mobilité et des étirements au bon moment de la séance (souhait 13), et voir comment se fait un
mouvement qu'il ne connaît pas (souhait 3).

Réussite : à la prochaine séance, l'app lui donne une séance faisable chez lui, lui dit quoi faire
avant, pendant et après, lui montre chaque mouvement, et propose des charges qui existent sur son
haltère.

## 2. Objectifs, non-objectifs, anti-objectifs

Objectifs
- Un programme maison en 4 séances (bas A, haut A, bas B, haut B), version 2 du programme, qui
  remplace la version 1 sans l'effacer.
- Des fourchettes de répétitions (8 à 12…) affichées partout où la cible apparaît, avec la double
  progression : le palier suivant de l'haltère quand toutes les séries atteignent le haut de la
  fourchette.
- Les charges suivent les vrais paliers de l'haltère (liste de charges possibles), au réglage comme
  dans la charge proposée.
- Échauffement (avant le premier exercice) et retour au calme (après la dernière série), propres à
  chaque séance, à cocher, sans rien compter comme une série.
- « Voir le mouvement » : deux photos (début, fin) qui alternent et 3 ou 4 consignes en français, pour
  chaque exercice du programme maison, ses remplaçants et les mouvements de l'échauffement.
- Le coach (chat, bilan du lundi) sait que Brayan s'entraîne chez lui, avec quel matériel, et ne
  propose plus de machine ni de charge impossible.

Non-objectifs (lots suivants)
- Le chat qui modifie le programme (lot 4), un écran pour changer la liste des charges de l'haltère
  (elle se change par une migration ou, plus tard, par le chat), des vidéos ou GIF, un minuteur de
  repos, l'enregistrement en base des cases cochées de l'échauffement.

Anti-objectifs
- Rien ne doit casser l'historique : les séances et séries de la version 1 restent lisibles, la
  version 1 reste en base.
- Pas de conseil médical : une douleur se traite comme aujourd'hui (renvoi vers un professionnel).
- Pas d'image dont la licence n'est pas confirmée (les GIF d'ExerciseDB restent écartés).
- Pas d'appel réseau vers un tiers à l'exécution : les photos sont servies par l'app.

## 3. Contraintes

- Stack : React 18, TypeScript strict, Vite, Vitest, oxlint (11 avertissements connus, pas un de
  plus), fonctions Vercel dans `api/`, Supabase Postgres 17 avec RLS. Pas de nouvelle dépendance npm.
- Interface et commentaires en français, identifiants en anglais.
- Base de production : aucune lecture ni écriture sans l'accord de Brayan. La migration 0009 passe
  avant le déploiement, avec son accord, par l'outil `apply_migration`.
- Retour arrière : la version en ligne aujourd'hui (96fed50) doit continuer de fonctionner sur une
  base migrée (colonnes ajoutées seulement, valeurs que l'ancien code sait afficher).
- Dépôt GitHub public : aucune donnée personnelle dans les fichiers (pas de poids, pas de douleur).
- Textes agrandis (iOS, jusqu'à 33 px) et VoiceOver : les nouvelles cartes et la feuille doivent
  rester lisibles, comme le lot 1.

## 4. Approches envisagées

A. **Tout dans la base, versionné avec le programme** (retenue). L'échauffement et le retour au calme
   sont des listes JSON sur chaque jour de programme ; les charges de l'haltère et le matériel
   disponible sont dans le profil ; les fiches du mouvement (photos, consignes) sont dans le code,
   reliées par le slug de l'exercice. Avantages : le programme reste un tout versionné (une nouvelle
   version copie aussi l'échauffement), le coach lit tout au même endroit, le lot 4 pourra tout
   changer sans déploiement. Coût : une migration, et `accept_proposal` à réécrire pour copier les
   nouvelles colonnes.

B. **Tout dans le code** : échauffements et paliers en constantes. Pas de migration pour eux, mais
   changer d'haltère demande un déploiement, l'échauffement ne suit pas les versions du programme, et
   le chat du lot 4 ne pourrait pas y toucher.

C. **Tables dédiées** (routines, étapes, matériel) : propre en théorie, mais trois tables et leur RLS
   pour un seul utilisateur et une vingtaine de lignes, sans gain visible.

Les fiches du mouvement restent dans le code dans toutes les approches : ce sont des textes et des
photos livrés avec l'app, pas des données de Brayan.

## 5. Conception

### 5.1 Matériel et charges

- Nouvelle valeur de matériel : `Haltère` (un seul haltère réglable). `Haltères` (deux haltères, la
  charge notée est celle d'un haltère) reste pour la version 1.
- `profile.dumbbell_loads numeric(5,2)[] not null default '{}'` : les charges possibles de l'haltère,
  triées, chacune > 0. Vide = inconnu : l'app retombe sur le pas de 2,5 kg d'aujourd'hui.
- `profile.available_equipment text[]` (nul = tout, comportement d'aujourd'hui) : le matériel de
  Brayan, par exemple `{Haltère, Poids du corps}`. Les remplaçants proposés (chat et bilan) ne
  sortent pas de cette liste.
- Domaine (`src/lib/domain/progression.ts`) :
  - `isDumbbell(equipment)` vrai pour `Haltère` et `Haltères` ;
  - `loadUnit(equipment)` : « kg par haltère » pour `Haltères`, « kg » sinon ;
  - `stepLoad(load, direction, equipment, dumbbellLoads)` : pour `Haltère` avec une liste connue, la
    charge possible juste au-dessus ou au-dessous (une charge hors liste saute à la plus proche dans
    le sens demandé ; aucune au-dessus du maximum ni au-dessous du minimum) ; sinon ± le pas
    d'aujourd'hui ;
  - `nextLoad(history, equipment, dumbbellLoads)` : la règle reste « toutes les séries validées à la
    dernière séance » ; la charge proposée devient la charge possible suivante, ou `null` quand
    l'haltère est au maximum. Le résultat dit aussi `atMax: true` dans ce cas.
- Le réglage de la charge (Stepper) reçoit une fonction de pas au lieu d'un pas fixe ; le texte sous
  la valeur dit « charges de l'haltère » au lieu de « par pas de 2,5 kg » quand la liste est connue.
  La saisie au clavier accepte toute valeur > 0 (Brayan peut avoir ajouté un disque).
- Haltère au maximum avec toutes les séries validées : sous le rappel « Dernière fois », la ligne
  « Haltère au maximum : descente en 4 secondes et pause de 2 secondes au point le plus dur. »

### 5.2 Fourchettes de répétitions

- `program_exercises.target_reps_min` existe déjà ; le client le lit (`targetRepsMin`) en plus de
  `targetReps` (le haut).
- Affichage : « 4 séries de 8 à 12 répétitions », « 4 × 8-12 », « 3 × 30-45 s ». Sans fourchette
  (min = max), rien ne change.
- Validation d'une séance (progression) : inchangée, chaque série au haut de la fourchette.
- Réglage des répétitions : la première série d'un exercice part du haut de la fourchette, comme
  aujourd'hui de la cible ; les suivantes reprennent la série précédente.
- Bilan : une proposition « volume » change le nombre de séries et le haut de la fourchette ; le bas
  suit en gardant l'écart (12 → 15 sur 8-12 donne 11-15). `accept_proposal` le fait en base.

### 5.3 Échauffement et retour au calme

- `program_days.warmup jsonb` et `program_days.cooldown jsonb`, nuls par défaut (rien à afficher),
  chacun un objet `{ "minutes": 5, "steps": [ { "label": text, "dose": text, "guide": text | null } ] }`
  (« Jumping jacks », « 1 min », `jumping-jacks`). Contrainte : nul, ou un objet dont `steps` est un
  tableau non vide et `minutes` un entier positif. Le client valide la forme à la lecture et ignore
  une routine mal formée plutôt que de planter.
- La série d'approche est une étape de l'échauffement, sans fiche (« Série d'approche », « 10
  répétitions du premier exercice, par côté s'il se fait d'un côté, à environ la moitié de la
  charge » : la moitié exacte n'existe pas toujours sur l'haltère).
- Écran de séance :
  - En tête, tant qu'aucune série n'est enregistrée aujourd'hui et que l'échauffement n'est ni fait ni
    passé : carte « Échauffement · 5 min », liste d'étapes à cocher (vraies cases à cocher, nom et
    dose lus ensemble), « Voir » à côté d'une étape qui a une fiche, et un bouton « Échauffement
    terminé ». Ensuite, une ligne repliée « Échauffement fait », qui se rouvre.
  - Séance terminée (carte « Séance terminée ») : section « Retour au calme · 4 min », même liste à
    cocher, au-dessus de « Revenir à Aujourd'hui ».
  - Un jour sans étapes (version 1) n'affiche rien de nouveau.
- Les cases cochées sont gardées sur l'appareil pour la journée (`localStorage`, une clé par jour,
  celles des autres jours effacées, comme l'exercice choisi). Rien en base : le coach n'en a pas
  besoin pour l'instant.
- La durée du titre (« 5 min ») est `minutes`, écrite avec le programme.

### 5.4 Fiches du mouvement

- Source : Free Exercise DB (github.com/yuhonas/free-exercise-db, licence Unlicense, domaine public),
  deux photos par exercice (`0.jpg` début, `1.jpg` fin). Une note de licence accompagne les photos
  dans le dépôt (`public/guides/LICENCE.txt`).
- Les photos retenues sont copiées dans `public/guides/<clé>-debut.webp` et `-fin.webp`,
  redimensionnées (600 px de large au plus) et compressées ; viser moins de 3 Mo au total. Elles ne se
  chargent qu'à l'ouverture d'une fiche.
- Catalogue des fiches dans le code (`src/lib/domain/guides.ts`) : clé (le slug de l'exercice, ou une
  clé d'étape d'échauffement), nom, chemins des deux photos, consignes en français (3 ou 4 phrases
  courtes), et une ligne « Sur la photo : … » quand la photo diffère de la façon de faire de Brayan
  (kettlebell au lieu de l'haltère, deux haltères au lieu d'un, banc au lieu d'une chaise).
- Le slug de l'exercice remonte jusqu'à l'écran de séance (`exercises(slug)` dans la lecture du
  programme).
- Feuille « Voir le mouvement » (composant `Sheet` existant, focus sur le panneau) : les deux photos
  en fondu, 1,5 s chacune, légendées « Début » et « Fin » ; avec « Réduire les animations », les
  deux côte à côte, immobiles. Texte alternatif : « Goblet squat, début du mouvement ». Les consignes
  en liste numérotée. Ligne de crédit : « Photos : Free Exercise DB, domaine public. »
- Le lien « Voir le mouvement » se place sous le nom de l'exercice en cours, seulement s'il a une
  fiche.

### 5.5 Programme maison (version 2)

Le contenu (exercices, séries, fourchettes, consignes, échauffements) est celui de la section « Lot 2 »
du doc, à ajuster selon le matériel que Brayan confirmera (banc, barre de traction, élastiques,
charges de l'haltère, douleurs). Règles :

- Nouveaux exercices au catalogue, matériel `Haltère` ou `Poids du corps`, avec groupe musculaire et
  remplaçants (`alternative_slugs`) pris parmi les exercices maison. Les mouvements sur un côté ont
  la note « Par bras » ou « Par jambe » sur la ligne du programme.
- Les exercices de la version 1 qui conviennent (pompes, gainages, relevé de jambes, dead bug) sont
  réutilisés tels quels.
- Ordre et jours : 4 jours de rang 1 à 4, comme la version 1 ; la montée en charge (2, 3 puis 4
  séances par semaine depuis la première séance) ne change pas.
- Un exercice présent deux jours y a exactement la même cible (séries, fourchette, note) : le suivi
  des séances, le bilan et `accept_proposal` raisonnent par exercice, pas par jour. Trois exercices
  sont dans ce cas depuis le § 5.5 ter : le rowing un bras, les pompes et le pont fessier sur une
  jambe.

### 5.5 bis Décisions prises après la relecture de la conception (choix de Claude)

- **Slugs de la version 2.** Les exercices maison sont de nouvelles lignes du catalogue, même quand
  la version 1 a un mouvement voisin : `squat-goblet` (et non `goblet-squat`), `rowing-un-bras`,
  `squat-bulgare`, `curl-marteau-un-bras`, etc. Réutiliser les lignes `Haltères` de la version 1
  garderait le mauvais matériel (`on conflict do nothing`) ; les renommer changerait l'affichage des
  séries passées. Seuls les exercices au poids du corps de la version 1 (pompes, gainages, relevé de
  jambes, dead bug) sont repris tels quels. Les fiches du mouvement acceptent des alias, pour que
  `goblet-squat` de la version 1 ait aussi la sienne.
- **Première séance maison.** Aucune charge proposée (« Première fois : prenez une charge
  confortable »), comme aujourd'hui pour un exercice nouveau ; le réglage suit déjà les charges de
  l'haltère. La charge proposée arrive dès la deuxième séance. Pas de `target_load_kg` inventé.
- **Stagnation et double progression.** Rester trois séances à la même charge en gagnant des
  répétitions est la double progression, pas une stagnation. Le signal devient : trois séances de
  suite à la même charge, aucune validée, et pas plus de répétitions au total à la dernière qu'à la
  première des trois dernières (un gain ancien ne couvre pas un plateau qui dure ; précisé après la
  relecture du 17/12). `LoadHistoryEntry` gagne `totalReps` (somme des répétitions de la séance).
- **Poids du corps au haut de la fourchette.** Quand toutes les séries de la dernière séance d'un
  exercice au poids du corps atteignent le haut de la fourchette, l'écran de séance affiche « Haut de
  la fourchette atteint la dernière fois : passez à la variante « Plus dur » de la fiche. » Chaque
  fiche d'un exercice au poids du corps a une consigne « Plus dur : … ». Sans fourchette (cible fixe
  de la version 1), pas de consigne. L'historique de la séance inclut pour cela les séries sans
  charge (sans changer celui du bilan ni de Parcourir, qui les ignorent toujours).
- **Ordre des séances.** La version 2 reprend l'ordre là où la version 1 s'est arrêtée (rang du
  dernier jour fait), comme aujourd'hui après une nouvelle version ; le verrou de 14 jours du bilan
  repart de son activation.

### 5.5 ter Programme revu pour l'haltère de Brayan (1 à 9 kg, 17/12)

Brayan a répondu le 17/12 : une barre d'environ 1 kg, deux disques de 2 kg et quatre de 1 kg,
chargés pareil des deux côtés, soit 1, 3, 5, 7 ou 9 kg. À 9 kg au plus, plusieurs lignes de
l'annexe auraient été validées au maximum en quelques séances, puis seraient restées trop légères
jusqu'à la fin de la garde des 90 jours (pas de changement d'exercice avant fin février 2027
environ). Revue faite par deux avis indépendants puis un arbitrage (choix de Claude) :

- Fourchettes plus hautes sur les lignes légères (12-20) et descente lente notée sur la ligne
  (« Lentes, descente en 3 s ») : à charge légère, la croissance musculaire demande des séries
  longues, proches de l'échec. Rowing : 3 × 12-20, 1 s de pause en haut, les deux jours.
- Fourchettes élargies sur les petits muscles (élévation latérale et oiseau 12-20, curl 8-15,
  développé épaules 8-15) : un palier de 2 kg y fait 29 à 67 % de plus, la fourchette doit
  l'absorber.
- Sortis du programme, gardés au catalogue comme remplaçants : le pont fessier lesté (pont sur une
  jambe à la place, les deux jours du bas), le soulevé de terre roumain à deux mains (soulevé de
  terre sur une jambe, l'autre main sur une chaise) et le développé au sol un bras (pompes, les deux
  jours du haut).
- `suggestLoad` : une fois le maximum validé, `atMax` reste vrai tant que la dernière séance est au
  maximum, même non validée ; la descente lente fait d'abord perdre des répétitions. Une hausse de
  volume ne l'efface pas (voir plus bas, `validatedThen`).
- Fiche d'expert : à 9 kg, le tempo, puis le volume par le bilan (haut de fourchette jusqu'à 30,
  puis une série de plus jusqu'à 6), la variante plus dure seulement après les trois premiers mois ;
  finir sous le bas de la fourchette après un palier est normal ; séries légères arrêtées à une ou
  deux répétitions de l'échec.
- Durée : environ 45 minutes avec l'échauffement et le retour au calme pour les séances du haut du
  corps, un peu moins pour le bas. Si c'est trop long, retirer d'abord une série aux élévations
  latérales et à l'oiseau.

Décisions de la relecture de cette révision (17/12 au soir, choix de Claude) :

- **Signal « Haltère au maximum »** (`dumbbell_max`, `src/lib/domain/signals.ts`). Sans lui, le
  bilan ne pouvait rien proposer à 9 kg : une séance validée ne fait jamais de stagnation, et sans
  signal déclencheur toute proposition est écartée. Il part quand la dernière séance d'un exercice
  à l'haltère unique est à sa charge la plus lourde et validée, et qu'au moins deux séances l'ont été
  à cette charge (la première à tempo normal, la seconde avec la descente lente), face à la cible
  d'aujourd'hui : après une hausse de volume, il faut de nouveau deux séances validées. Il déclenche
  le bilan (`TRIGGER_SIGNALS`) et dit le total des répétitions de la dernière séance. Le bilan
  propose alors un « volume » : haut de la fourchette relevé de 4 ou 5 répétitions (30 au plus),
  puis, à partir de 25, une série de plus (6 au plus). Un seul changement de programme toutes les
  deux semaines, comme avant.
- **Stagnation au maximum.** Une stagnation à la charge la plus lourde, déjà validée avant la
  série, porte `atDumbbellMax` : le bilan ne propose rien sur cet exercice, ni charge plus basse
  (la consigne de tempo disparaîtrait de l'écran), ni volume, et le code l'assure
  (`tempoPlateauGuard`, motif `tempo_plateau`). Troisième relecture : « une série de plus », admise
  d'abord, alourdissait à chaque bilan une cible déjà manquée, en particulier juste après une hausse
  de volume (3 × 25 manqué, puis 4 × 25…), et trois refus auraient fait taire la paire
  `volume:<exercice>`, dont le signal « Haltère au maximum » a besoin. Seconde relecture : le bilan
  juge aussi chaque séance face à la cible de sa propre version (`validatedThen`, lu comme dans
  `fetchLoadHistory`, par les jours de programme des séances lues), pour la série de la stagnation
  comme pour cette mention ; et « déjà validée au maximum » se lit sur les 500 dernières séries à
  cette charge (`maxValidated`), comme l'écran de séance, et non sur les six semaines du bilan ;
  une lecture par exercice (troisième relecture), et seulement pour ceux faits à cette charge dans
  les six semaines : le bilan voit au moins ce que voit l'écran, qui partage ses 500 séries entre
  les exercices du jour. Une hausse de volume ne fait donc plus d'une séance validée une séance
  manquée.
- **Validation face à la cible de sa séance.** `fetchLoadHistory` lit aussi la cible de chaque
  exercice dans chaque version (`program_exercises`, filtrée sur les exercices de la séance) ;
  `summarizeHistory` en tire `validatedThen`. `suggestLoad` s'en sert pour `atMax` : une hausse de
  volume acceptée n'efface plus la consigne de tempo. La charge proposée et le signal « Haltère au
  maximum » jugent toujours face à la cible d'aujourd'hui ; la stagnation, face à celle de chaque
  séance (voir le point précédent).
- **Consignes des lignes lues par le coach et le bilan.** `note` (« Lentes, descente en 3 s »,
  « Par bras »…) entre dans le contexte du coach et dans le message du bilan, avec la fourchette
  entière ; un exercice présent deux jours n'y figure qu'une fois.
- **Variante plus dure : limite connue, à régler avant la fin des trois premiers mois.** Un
  remplacement (`accept_proposal`, branche `exercise_swap`) ne change que l'exercice de la ligne :
  séries, fourchette et consigne restent. Passer d'un exercice à deux mains à un exercice sur une
  jambe (goblet squat vers montée sur une marche) garderait une consigne sans « Par jambe », et
  l'inverse (soulevé de terre sur une jambe vers le roumain) une consigne « Par jambe » fausse. Le
  goblet squat n'a donc pas de variante sur une jambe au catalogue pour l'instant (le squat bulgare
  est déjà au programme), et la fiche d'expert dit « seulement là où le catalogue en a une ». Les
  remplacements étant fermés pendant les 90 premiers jours, la règle sur la consigne et la
  fourchette d'une ligne remplacée se décidera avec le lot 4 (le chat modifie le programme).
- **Pompes.** La fiche donne l'échelle entière : mains sur une chaise sous 8 au sol, puis au sol,
  puis pieds sur la chaise.

### 5.6 Coach et bilan

- Prompts (`api/chat.ts`, `api/review.ts`) : Brayan s'entraîne à la maison, avec un haltère réglable
  et le poids du corps ; plus de « en salle », plus de « machine prise » comme motif type.
- Fiche d'expert (`api/_lib/expertise.ts`) : double progression, charges réelles de l'haltère,
  conduite à tenir au maximum de l'haltère (tempo, pause, variante sur une jambe), séries par côté.
- Contexte du coach (`coachContext`) : le matériel disponible et les charges de l'haltère ; la
  fourchette y est déjà.
- Remplaçants : `replacementCandidates` reçoit le matériel disponible et écarte le reste. Dans le
  bilan, un remplaçant déjà au programme est aussi écarté (`swapCandidates`, et la même garde dans
  `accept_proposal`) : il y serait deux fois (seconde relecture du 17/12).
- Carte d'une proposition de volume : sur une fourchette, elle montre la fourchette qui sera gardée
  (« Passer à 4 séries de 11 à 15 »), comme `accept_proposal` l'applique.
- Fiche d'expert : la règle de repos du programme maison (90 s sur les deux premiers exercices,
  60 s ensuite).
- Garde-fous du bilan (`api/_lib/guards.ts`) : pour un exercice `Haltère` avec une liste connue, une
  proposition de charge doit être une charge de la liste, au plus un palier au-dessus ou au-dessous
  de la dernière charge (la règle des 20 % ne s'applique pas : un palier de 2 kg sur 8 kg fait 25 %).

### 5.7 Base : migration 0009

Ajouts seulement, dans l'ordre :
1. Colonnes `profile.dumbbell_loads`, `profile.available_equipment`, `program_days.warmup`,
   `program_days.cooldown`, avec leurs contraintes et commentaires.
2. `accept_proposal` remplacée à l'identique de 0006, plus : copie de `warmup` et `cooldown` dans la
   nouvelle version, et le bas de fourchette qui suit le haut dans une proposition « volume ».
3. Données, pour chaque utilisateur qui a un programme actif (un seul aujourd'hui), de façon
   idempotente (rien si une version maison existe déjà) : nouveaux exercices (`on conflict do
   nothing`), version suivante du programme avec ses 4 jours, leurs exercices et leurs
   échauffements, activée à la place de l'ancienne ; profil mis à jour (charges et matériel). Les
   propositions encore en attente, sauf la cible de protéines, sont retirées : elles visaient le
   programme de la salle, et les marquer refusées compterait des refus que Brayan n'a pas faits.
4. `src/lib/database.types.ts` mis à jour à la main pour les nouvelles colonnes.

Compatibilité arrière : l'ancien code (96fed50) lit la version 2 sans erreur ; il affiche « kg » pour
`Haltère`, le haut de la fourchette comme cible et le pas de 2,5 kg. Il ignore les nouvelles colonnes.

## 6. Mise en ligne, dans l'ordre

1. Brayan valide le programme et donne son matériel ; la migration 0009 est écrite avec ces valeurs.
2. Tests, typecheck, lint et build dans le cloud ; relectures indépendantes ; corrections.
3. Avec l'accord de Brayan : migration 0009, puis déploiement de la branche (qui contient 96fed50),
   puis vérification du bundle servi et des erreurs.
4. Brayan ferme puis rouvre l'app.

## 7. Laissé au constructeur

- La forme exacte des composants (`RoutineCard`, `GuideSheet`…) et leurs classes CSS, dans le style
  des cartes existantes.
- Le format interne du stockage local des cases cochées.
- La rédaction des consignes, courtes, concrètes, sans vocabulaire médical.

## 8. Questions ouvertes (à Brayan)

- Charges de l'haltère : réponse du 17/12. Une barre en métal d'environ 1 kg (« au moins 1 kg »),
  deux disques de 2 kg et quatre de 1 kg, chargés pareil des deux côtés : 1, 3, 5, 7 ou 9 kg. La
  migration les enregistre dans `profile.dumbbell_loads`. Le maximum de 9 kg a conduit à revoir
  l'annexe (§ 5.5 ter).
- Banc, barre de traction, élastiques : aucun (réponse du 17/12 au soir). L'hypothèse de l'annexe
  et de la migration, « ni banc ni barre », est confirmée.
- Mouvement à éviter : aucun (même réponse), mais ménager les articulations : échauffement sans
  saut (marche sur place au lieu des jumping jacks), et la fiche du coach le dit.

Toutes les questions ont leur réponse ; la migration et la mise en ligne ont été décidées le 17/12
au soir.

## Annexe : programme proposé à Brayan le 17/12, revu pour un haltère de 1 à 9 kg (ni banc ni barre, confirmé)

Repos : 90 s sur les deux premiers exercices, 60 s ensuite, sans pause entre les deux côtés.

| Jour | # | Slug | Exercice | Séries × répétitions | Note |
|---|---|---|---|---|---|
| 1 Bas du corps A | 1 | squat-goblet | Goblet squat | 3 × 12-20 | Lentes, descente en 3 s |
| | 2 | fentes-arriere-goblet | Fentes arrière, haltère contre la poitrine | 3 × 8-12 | Par jambe |
| | 3 | mollets-une-jambe | Mollets sur une jambe, sur une marche | 3 × 12-20 | Par jambe |
| | 4 | pont-fessier-une-jambe | Pont fessier sur une jambe | 3 × 10-15 | Par jambe |
| | 5 | gainage-planche | Gainage planche (v1) | 3 × 30-45 s | |
| 2 Haut du corps A | 1 | pompes | Pompes (v1) | 3 × 8-15 | |
| | 2 | rowing-un-bras | Rowing un bras, main sur une chaise | 3 × 12-20 | Par bras, 1 s de pause en haut |
| | 3 | developpe-epaules-un-bras | Développé épaules un bras, debout | 3 × 8-15 | Par bras |
| | 4 | elevation-laterale-un-bras | Élévation latérale un bras | 3 × 12-20 | Par bras |
| | 5 | extension-triceps-deux-mains | Extension triceps au-dessus de la tête | 3 × 12-20 | Lentes, descente en 3 s |
| 3 Bas du corps B | 1 | sdt-une-jambe | Soulevé de terre sur une jambe | 3 × 8-12 | Par jambe, l’autre main sur une chaise |
| | 2 | squat-bulgare | Squat bulgare, pied arrière sur une chaise | 3 × 8-12 | Par jambe |
| | 3 | pont-fessier-une-jambe | Pont fessier sur une jambe | 3 × 10-15 | Par jambe |
| | 4 | gainage-lateral | Gainage latéral (v1) | 3 × 30-45 s | Par côté |
| | 5 | releve-de-jambes | Relevé de jambes (v1) | 3 × 10-15 | |
| 4 Haut du corps B | 1 | rowing-un-bras | Rowing un bras | 3 × 12-20 | Par bras, 1 s de pause en haut |
| | 2 | pompes | Pompes (v1) | 3 × 8-15 | |
| | 3 | pullover-sol | Pull-over au sol, haltère à deux mains | 3 × 12-20 | Lentes, descente en 3 s |
| | 4 | oiseau-un-bras | Oiseau un bras, buste penché | 3 × 12-20 | Par bras |
| | 5 | curl-un-bras | Curl un bras | 3 × 8-15 | Par bras |

Remplaçants et variantes au catalogue (avec fiche) : dead-bug (v1), pompes-inclinees,
pompes-pieds-sureleves, tractions (si barre), developpe-couche-un-bras (si banc), squat-sumo-haltere,
step-up-haltere, pont-fessier-leste, sdt-roumain-haltere, developpe-sol-un-bras,
curl-marteau-un-bras, kickback-triceps, squat-poids-du-corps.

Échauffement, 5 min, sans saut (demande du 17/12 au soir : ménager les articulations). Bas du
corps : marche sur place, genoux hauts, 1 min (sans fiche) ; cercles de hanches, 10 par
sens (cercles-hanches) ; squats à vide lents, 10 (squat-poids-du-corps) ; fentes avec rotation du
buste, 5 par côté (fente-rotation) ; ponts fessiers, 10 (pont-fessier) ; série d'approche, 10
répétitions du premier exercice, par côté s'il se fait d'un côté, à environ la moitié de la charge
(sans fiche). Haut du corps : marche sur place,
genoux hauts, 1 min ; cercles de bras, 10 par sens (cercles-bras) ; dos rond, dos creux à quatre pattes, 8
(chat-vache) ; pompes mains sur une chaise, 10 (pompes-inclinees) ; ouvertures de la poitrine bras
tendus, 10 (ouverture-poitrine) ; série d'approche à la séance 4 seulement (la séance 2 commence par
des pompes).

Retour au calme, 5 min (bas du corps) ou 4 min (haut du corps), 30 s par position et par côté. Bas du corps : quadriceps, pied arrière sur le
canapé (etirement-quadriceps) ; ischios assis (etirement-ischios) ; fléchisseur de hanche, un genou
au sol (etirement-flechisseurs) ; fessier allongé (etirement-fessier) ; mollet contre un mur
(etirement-mollet). Haut du corps : pectoraux et avant des épaules avec un manche à balai
(etirement-pectoraux) ; position de l'enfant (posture-enfant) ; triceps derrière la tête
(etirement-triceps) ; épaule, bras croisé devant la poitrine (etirement-epaule).
