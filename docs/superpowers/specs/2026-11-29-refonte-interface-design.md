# Conception — Refonte de l'interface dans l'esprit de Santé (iOS 27.3)

**Date :** 29 novembre 2026
**Auteur :** Brayan (conception avec Claude)
**Statut :** à valider
**Références :**
- Audit UI/UX validé par Brayan : page privée https://claude.ai/artifact/ADUECHJTHx7gVQArRr7V3p
- Maquettes : Figma https://www.figma.com/design/qoY9cBFRlOxCl9rZFjotwf, page « Maquettes » (16 écrans, §7.5)
- Spec principale : `docs/superpowers/specs/2026-11-16-app-suivi-sport-design.md`
- Raccord Apple Santé : `docs/superpowers/specs/2026-11-29-raccord-apple-sante-design.md`

---

## 1. Intention et pourquoi

L'app marche, mais elle se lit mal. Les chiffres sont des phrases, toutes les cartes se ressemblent, le compte s'affiche sous chaque onglet, et il n'existe qu'une seule courbe. Surtout, deux mois de données de la montre sont en base et ne s'affichent nulle part : le Bilan reste une phrase tant qu'aucune séance, aucun repas ni aucune pesée n'est saisi.

Brayan veut une interface « beaucoup plus belle, avec des KPI, des diagrammes », dans l'esprit de la nouvelle app Santé d'iOS 27.3 : voir d'un coup d'œil où il en est (séance du jour, protéines, nuit, pas, récupération), puis lire ses tendances.

La refonte change la façon de montrer et de saisir. Elle ne change ni ce que l'app calcule pour le bilan, ni ce qu'elle envoie à l'IA. Une seule exception de fond, demandée par l'audit : pouvoir corriger une série mal saisie.

## 2. Objectifs

- Montrer les données de la montre dès qu'elles existent : sur Aujourd'hui, dans Parcourir et dans le Bilan.
- Une vue d'accueil qui dit en quelques secondes où en est la journée.
- Des KPI et des graphiques pour chaque mesure réellement disponible : séries et charges, protéines, poids hebdomadaire, tour de taille, pas, sommeil, fréquence cardiaque au repos, variabilité, VO2 max.
- Une saisie en séance plus rapide qu'aujourd'hui : moins de gestes, presque plus de clavier, une série corrigeable.
- Traiter les constats de l'audit (tableau du §13).
- Deux thèmes, clair et sombre, conformes au niveau AA des WCAG 2.2, confortables sur iPhone en mode écran d'accueil.

## 3. Non-objectifs

- Aucun nouveau calcul de santé : pas de score de préparation, pas d'« âge de santé », pas de calories, ni dans les chiffres ni dans les graphiques.
- Aucun changement de l'IA : mêmes appels, mêmes données envoyées (signaux calculés et résumé), mêmes garde-fous, mêmes modèles.
- Aucun changement du schéma de la base. La suppression d'une série passe par la politique RLS existante (`session_sets_owner`, `for all`).
- Pas de bibliothèque de graphiques ni de composants : CSS et SVG maison, comme aujourd'hui.
- Pas de minuteur de repos, pas de nouvelle mesure de la montre, pas d'objectif de pas réglable.

## 4. Anti-objectifs

Ce qui ferait échouer la refonte même si tout fonctionne :

- **Une saisie en séance plus longue qu'avant.** C'est l'anti-objectif n°1 de la spec ; chaque écran de séance est jugé à cette aune.
- **Une belle façade qui trompe** : une échelle tronquée sans le dire, un chiffre sans sa période, une moyenne là où Brayan a décidé d'une dernière pesée.
- **Une couleur qui porte seule le sens.** Chaque état a aussi un mot ou une icône.
- **Un conseil médical déguisé.** Une fréquence au repos en hausse ou une variabilité en baisse se lisent comme une récupération moins bonne, jamais comme un symptôme (spec du raccord, §9.5).
- **Une série perdue à cause de la nouvelle interface.** L'enregistrement optimiste et la file des séries non synchronisées restent.

## 5. Contraintes

| Contrainte | Origine |
|---|---|
| iPhone 16 Pro, Safari, app posée sur l'écran d'accueil | spec §5 |
| Saisie en séance faisable debout, entre deux machines | spec §4 |
| Pas de calories | spec §3, raccord §7 |
| Poids hebdomadaire, affiché comme dernière pesée, tendance sur 3 semaines | décision de Brayan du 29/11 |
| Protéines : cible 120 g, plancher 100 g, cible non modifiable directement | décision de Brayan du 29/11 |
| Calculs dans `src/lib/domain`, en fonctions pures et testées ; les graphiques n'affichent que des points déjà calculés | Brayan |
| L'IA ne reçoit que des signaux calculés, jamais les données brutes | spec §9 |
| Pas de commit sans demande de Brayan ; pas de mise en production sans son accord explicite | Brayan |
| Toute la suite de tests au vert (424 tests au départ) | Brayan |
| Supabase sur l'offre gratuite : vérifier que le projet n'est pas en pause avant de toucher à la base | expérience du projet |
| Pas de nouvelle dépendance d'exécution | ma proposition, dans la ligne de l'existant |

## 6. Approches

L'organisation de l'app a été choisie par Brayan parmi trois :

| Approche | Ce qu'elle donne | Verdict |
|---|---|---|
| A. Cinq onglets : Aujourd'hui · Séance · Protéines · Corps · Bilan | Le moins de changements ; cinq onglets serrés ; la montre n'a pas de place hors d'Aujourd'hui | Écartée |
| **B. Trois onglets comme Santé : Aujourd'hui · Parcourir · Bilan, et un mode séance plein écran** | Le plus proche de Santé, une seule place par chose, une séance sans distraction ; la plus grosse réorganisation ; un geste de plus pour ouvrir la séance quand l'app repart de zéro | **Retenue par Brayan** |
| C. Quatre onglets : Aujourd'hui · Séance · Parcourir · Bilan | La séance garde son onglet ; un onglet vide trois jours sur sept, qui répète Aujourd'hui | Écartée |

Raisons de B : aucune habitude à casser (aucune séance n'est encore saisie), les KPI et la montre sont visibles dès l'ouverture, et le mode plein écran sert le mieux l'anti-objectif n°1. Le geste de plus est compensé : l'app s'ouvre directement en mode séance quand la séance du jour est commencée et pas terminée (§8.3).

## 7. Le modèle visuel

**Source.** Les articles sur iOS 27.3 décrivent les fonctions de la nouvelle app Santé, pas son apparence. Le modèle vient donc des trois écrans publiés par Apple (newsroom du 3 novembre 2026) : une rangée de pastilles en haut, un titre qui est une phrase suivi d'une explication chiffrée, un grand visuel, des cartes très arrondies (libellé, statut, graphique, phrase), des liens colorés vers le détail, une barre d'onglets flottante en verre translucide. Les images d'Apple ne montrent que le thème clair : le sombre est conçu avec le même soin.

**Règle d'ensemble.** L'esprit Santé sert à lire. L'écran de séance garde sa priorité : aller vite.

### 7.1 Couleurs

Les noms sont ceux des variables Figma ; dans le code, chacun devient une propriété CSS (`--fond-page`, `--categorie-seance`…), définie pour le clair et redéfinie pour le sombre selon `prefers-color-scheme`. Elles remplacent les variables actuelles de `src/index.css`.

| Jeton | Clair | Sombre | Usage |
|---|---|---|---|
| `fond/page` | #F2F2F7 | #000000 | fond des écrans |
| `fond/carte` | #FFFFFF | #1C1C1E | cartes, tuiles |
| `fond/carte-2` | #E9E9EF | #2C2C2E | boutons secondaires, contrôle segmenté, tuiles internes |
| `fond/verre` | #FFFFFF à 74 % | #2C2C2E à 74 % | barre d'onglets (avec flou d'arrière-plan) |
| `texte/principal` | #000000 | #FFFFFF | texte |
| `texte/secondaire` | #636366 | #AEAEB2 | texte secondaire, axes (≥ 5,4:1 sur les fonds) |
| `ligne/grille` | #E5E5EA | #38383A | séparateurs, grilles de graphique |
| `ligne/contour` | #8E8E93 | #8E8E93 | contour des champs (≥ 3:1 sur la carte) |
| `action/teinte` | #007AFF | #0A84FF | liens, onglet actif, petites actions |
| `action/encre` / `action/sur-encre` | #1C1C1E / #FFFFFF | #FFFFFF / #000000 | bouton principal et son texte |
| `categorie/seance` | #FF9500 | #D4760A | entraînement |
| `categorie/corps` | #AF52DE | #BF5AF2 | poids, mensurations |
| `categorie/proteines` | #34C759 | #2AAE4C | protéines |
| `categorie/sommeil` | #5856D6 | #6866EA | sommeil |
| `categorie/activite` | #30B0C7 | #2FA6BA | pas, distance, minutes d'exercice, heures debout, étages |
| `categorie/coeur` | #FF2D55 | #FF375F | fréquence au repos, variabilité, VO2 max |
| `voile/<catégorie>`, `voile/teinte` | la teinte à 14 % | la teinte à 26 % | fonds d'icône, piste d'anneau |
| `sommeil/eveil`, `paradoxal`, `leger`, `profond` | #AEAEB2, #9C9AF2, #5856D6, #2E2C8C | #636366, #B4B2FF, #7472F0, #4341B8 | phases du sommeil |
| `etat/bon`, `attention`, `serieux`, `critique` | #0CA30C, #FAB219, #EC835A, #D03B3B | identiques | états, toujours avec une icône et un mot |

- Les six couleurs de catégorie ont été vérifiées avec le validateur de palette de la méthode de dataviz : distinguables en vision normale et pour les trois daltonismes, en clair sur #FFFFFF et en sombre sur #1C1C1E, dans l'ordre séance, corps, protéines, sommeil, activité, cœur. Cet ordre est celui des tuiles de Parcourir.
- Les phases du sommeil forment une rampe ordinale indigo (paradoxal, léger, profond), validée dans les deux thèmes ; l'éveil est en gris.
- **Le texte ne prend jamais la couleur d'une catégorie.** L'identité vient de l'icône ou de la marque placée à côté. Seule exception : un libellé posé dans un bloc coloré, en blanc ou en presque-noir selon la luminance du bloc.

### 7.2 Typographie

- La police système de l'iPhone (SF Pro), réglée sur la taille du texte d'iOS (`font: -apple-system-body` à la racine, repli 17 px). Toutes les tailles sont en `rem` : si Brayan agrandit le texte dans Réglages, l'app suit.
- Échelle : grand titre 34, titre-phrase 30, titre de section 22, titre de carte 17 semi-gras, corps 17, texte secondaire 15, note 13, légende 12, axe 11 (au moins 11 px).
- Chiffres-clés : variante arrondie du système (`ui-rounded`, SF Pro Rounded), gras. Un seul chiffre héros (≥ 48 px) par vue.
- `tabular-nums` seulement là où les chiffres s'alignent en colonne (axes, listes) ; chiffres proportionnels ailleurs.
- Les maquettes Figma sont en Inter : le moteur de rendu de Figma n'a pas SF Pro. L'app, elle, utilise la police système.

### 7.3 Formes et matières

- Marge de page 16 ; écarts de 12 à 16 ; cartes arrondies à 24, tuiles à 20-22, pastilles à 16.
- Barre d'onglets flottante en capsule, translucide (`backdrop-filter: blur()` sur `fond/verre`, repli opaque), posée au-dessus de la barre d'accueil, en respectant `safe-area-inset-bottom`.
- **Un seul bouton principal par vue**, en bas, à portée de pouce : fond `action/encre`, texte `action/sur-encre`, en capsule de 54 de haut. Contraste maximal dans les deux thèmes, utile sous l'éclairage d'une salle.
- Boutons secondaires sur `fond/carte-2` ; liens et petites actions en `action/teinte`.
- Feuilles (sheets) : poignée en haut, fermeture d'un glissement vers le bas, page du dessous figée, focus placé dans la feuille.
- Toucher : toute cible fait au moins 44 × 44 pt ; les boutons s'enfoncent légèrement au toucher (`:active`), sans animation quand `prefers-reduced-motion` est actif.

### 7.4 Graphiques

Formes retenues, selon le travail de chaque donnée :

| Donnée | Forme |
|---|---|
| Protéines du jour face à la cible | anneau (jauge circulaire), piste dans le voile de la catégorie, repère du plancher de 100 g |
| Pas, sommeil, protéines sur 7 jours | colonnes, avec lignes de référence (8 000 pas ; 7 h et 6 h ; 120 g et 100 g) |
| Fréquence au repos, variabilité | courbe, avec la ligne de l'habitude (médiane des 28 jours précédents) |
| Poids hebdomadaire, tour de taille | courbe à marqueurs, un point par mesure |
| VO2 max (rare) | points espacés |
| Phases d'une nuit | barre segmentée haute : blocs à 2 px d'écart, durée imprimée dedans quand elle tient, légende |
| Avancement d'une séance | barre segmentée fine, un segment par exercice |
| Chiffres d'une semaine | tuiles : libellé, valeur, écart à une période nommée, petit graphique facultatif |

Règles de tracé (la méthode de dataviz, appliquée telle quelle) :

- Colonnes de 24 px au plus, extrémité arrondie à 4 px, base carrée ; courbes de 2 px, jointures arrondies ; marqueurs d'au moins 8 px, cerclés de 2 px de la couleur de fond ; grilles de 1 px, pleines, discrètes. Un seul axe vertical par graphique.
- Libellés sélectifs : l'extrême, le dernier point ou celui dont parle la phrase, jamais un nombre sur chaque point. Une légende dès deux éléments à distinguer ; les lignes de référence y sont nommées.
- Mise en avant : quand l'histoire est « aujourd'hui » ou « ces jours-là », les autres colonnes passent à 40 % d'opacité (pas d'aujourd'hui en cours, jours sous la cible de protéines).
- Toucher une colonne ou un point affiche sa valeur et sa date. Chaque graphique a un résumé lu par VoiceOver (« 7 450 pas par jour en moyenne, du 23 au 29 novembre, objectif 8 000 ») et ses valeurs restent disponibles sous forme de liste pour les lecteurs d'écran.
- Les composants de graphique reçoivent des points déjà calculés. Ils ne font ni moyenne, ni seuil, ni tri métier.

### 7.5 Maquettes de référence

Fichier Figma « Suivi sport — refonte », page « Maquettes ». Les valeurs y sont des exemples, cohérents d'un écran à l'autre ; l'app affiche les vraies données.

| Écran | Clair | Sombre |
|---|---|---|
| Aujourd'hui, jour d'entraînement | 4:2 | 4:278 |
| Mode séance | 7:143 | 7:236 |
| Parcourir | 8:187 | 8:372 |
| Détail Sommeil | 9:291 | 9:418 |
| Bilan | 10:355 | 10:557 |
| Premier lancement : Aujourd'hui | 12:465 | — |
| Premier lancement : Bilan | 12:620 | — |
| Détail Protéines | 13:571 | — |
| Feuille Nouvelle mesure | 13:722 | — |
| Détail Corps | 14:615 | — |
| Détail Cœur | 14:739 | — |

Les composants (pastille, barre d'onglets, barre de statut, bouton principal, 21 icônes) sont sur la page « Composants ». Les icônes sont des SVG 24 × 24, trait de 2 ; leurs tracés sont recopiés à l'annexe A, et le code les reprend de là.

Le quota de lectures Figma du mois (offre gratuite) est épuisé depuis la relecture de cette conception : la mise en œuvre ne dépend pas de Figma. La comparaison écran par écran se fait avec les captures des maquettes gardées par la session de conception, et Brayan peut toujours ouvrir le fichier dans Figma.

## 8. Navigation et écrans

### 8.1 Structure

- **Trois onglets** : Aujourd'hui (par défaut), Parcourir, Bilan. Chacun a son bouton de profil en haut à droite.
- **Pages de détail** empilées dans leur onglet, avec un bouton de retour qui porte le nom de la page précédente (« ‹ Parcourir »). Le geste ou le bouton retour du système ramène aussi à la page précédente, et un rechargement garde l'onglet et la page en cours.
- **Mode séance** : plein écran, au-dessus des onglets, sans barre d'onglets.
- **Feuilles** : Assistant, Profil, Nouvelle mesure, Repas récurrents, Modifier une série.
- **Ouverture** : sur Aujourd'hui ; directement en mode séance si la séance du jour est en cours, c'est-à-dire qu'elle a au moins une série, n'est ni terminée ni arrêtée (§8.3), et que sa dernière série date de moins de 2 heures. Passé ce délai, l'app s'ouvre sur Aujourd'hui, qui propose de reprendre.
- **Assistant** : un bouton (bulle) dans l'en-tête d'Aujourd'hui, à gauche du profil, l'ouvre tous les jours avec le contexte de la journée (le contexte « séance » actuel, sans exercice) : séance manquée, écart au repas, question générale. En mode séance, il garde le contexte de l'exercice en cours ; dans le Bilan, celui de la proposition.
- **Mémoire des onglets** : changer d'onglet ne vide jamais l'écran. Les données déjà lues s'affichent tout de suite et se rafraîchissent en arrière-plan (au retour de l'app au premier plan, comme aujourd'hui pour le changement de jour). Le premier chargement montre la forme du contenu (squelettes), jamais une page blanche.
- **Profil** (feuille) : adresse du compte, changement du mot de passe (le formulaire actuel), état de la montre (« synchronisée aujourd'hui à 08:12 »), « Se déconnecter » avec confirmation dans la page.

### 8.2 Aujourd'hui

De haut en bas : la date (« Lundi 30 novembre »), l'assistant et le profil, les pastilles, le titre-phrase, puis les cartes.

**Jours de séance.** Un jour est un jour de séance s'il est prévu par le programme **en tenant compte de sa montée en charge** (`docs/programme-muscu-4j.md`) : semaines 1 et 2, lundi et mercredi ; semaines 3 et 4, lundi, mercredi et jeudi ; ensuite les quatre jours. Les semaines se comptent depuis la première séance de programme, exactement comme `plannedDays` et `RAMP_UP` dans `signals.ts`, qui fournissent la règle (à exposer comme fonction réutilisable plutôt qu'à recopier). Avant toute séance, le prochain jour de séance est le prochain lundi ou mercredi. Un jour du programme qui n'est pas encore prévu (mardi en semaine 1) est un jour de repos ; sa carte Semaine propose quand même « Faire la séance du jour (haut du corps A) », qui ouvre le mode séance. Les pastilles de la semaine (L M M J dans la maquette 4:2, qui montre une semaine à quatre séances) n'affichent que les jours prévus cette semaine-là, et le décompte suit (« 0 sur 2 » en semaine 1).

**Pastilles** (défilantes ; toucher une pastille amène à sa carte) :

| Pastille | Valeur |
|---|---|
| Séance | « À faire », « 2 sur 5 », « Faite », « Arrêtée », « Manquée », « Repos » ou « Demain » |
| Protéines | grammes du jour |
| Sommeil | durée de la nuit dernière |
| Récupération | « Bonne », « Moins bonne » ou « — » (icône d'état avec le mot) |
| Pas | pas du jour |

**Titre-phrase**, choisi par le code selon la première règle qui s'applique (aucun appel à l'IA) :

1. Séance du jour en cours (commencée, ni terminée ni arrêtée) : « Séance en cours », puis « 2 exercices sur 5. Reprenez où vous en étiez. »
2. Séance du jour terminée : « Séance terminée », puis le nombre de séries enregistrées.
3. Séance du jour arrêtée avant la fin : « Séance arrêtée », puis « 3 exercices sur 5 », avec « Reprendre » dans la carte.
4. Séance du jour déclarée manquée : « Séance manquée », puis « Prochaine séance mercredi : bas du corps B. » La carte propose « Faire la séance quand même » (enregistrer une série rouvre la séance, comportement actuel de `findOrCreateSession`).
5. Aucune séance jamais saisie : « Première séance demain » (ou le jour qu'il faut), puis le conseil de la règle 6. Elle passe avant les règles 6 à 8 : c'est le cas de la maquette 12:465, un dimanche.
6. Jour de séance, séance pas commencée : « Séance du jour : bas du corps », puis le nombre d'exercices et la progression la plus notable (« La presse à cuisses passe à 82,5 kg : vous avez validé vos 4 séries la dernière fois. ») ; la toute première fois, « prenez des charges confortables : l'app proposera ensuite la progression ».
7. Jour de repos et récupération moins bonne : « Récupération moins bonne », puis les faits (« Nuit de 5 h 40, fréquence au repos à 62 bpm contre 56 d'habitude. »).
8. Jour de repos : « Journée de récupération », puis « Prochaine séance lundi : bas du corps A. »

**Cartes, jour d'entraînement** (maquette 4:2) : Séance (semaine en pastilles L M M J, exercices avec cible et charge proposée, bouton « Commencer la séance »), Protéines, Sommeil, Récupération, Pas.

**Jour de repos** : la carte Séance devient « Semaine » (séances faites sur prévues, prochaine séance) et passe après Sommeil et Récupération.

**Cartes** :
- **Protéines** : anneau vers 120 g avec le repère des 100 g ; les repas récurrents en boutons (un geste ajoute le repas) ; « + Autre » ouvre la saisie libre ; la phrase « Encore 56 g pour la cible ».
- **Sommeil** : durée de la nuit dernière, barre des phases, écart à la moyenne de la semaine.
- **Récupération** : l'état, deux tuiles (fréquence au repos et variabilité, chacune avec son habitude), une phrase. Règle au §9.3.
- **Pas** : pas du jour, colonnes des 7 derniers jours avec la ligne des 8 000, moyenne.
- **Pesée de la semaine** : apparaît quand aucune pesée n'a eu lieu depuis 7 jours, avec « Nouvelle mesure ». *Révisé le 11 décembre 2026 : quand la balance envoie le poids par Apple Santé, la carte devient « Tour de taille de la semaine » et n'apparaît que pour le tour de taille.*
- **Bilan de la semaine** : le bilan s'établit toujours à l'ouverture de l'onglet Bilan par Brayan (spec principale, §12) ; aucun appel au modèle ne part en arrière-plan. La carte annonce donc ce qu'il y a à ouvrir. À partir du lundi, tant que le bilan de la semaine n'est pas établi et que la période contient des données : « Votre bilan de la semaine vous attend ». Une fois établi, tant que des propositions attendent : « 2 propositions à décider ». Sinon la carte disparaît. Dans les deux cas, elle mène à l'onglet Bilan.
- **Pour bien démarrer** (maquette 12:465) : trois étapes (créer ses repas récurrents, faire sa première pesée, faire sa première séance), cochées automatiquement, avec l'avancement « 0 sur 3 ». La carte disparaît quand les trois sont faites.

**États vides** : chaque carte a le sien et dit quoi faire (« Créez vos repas récurrents pour ajouter vos protéines d'un geste » avec un bouton ; « Pas de nuit reçue de la montre »). Aucune carte ne disparaît sans explication.

### 8.3 Mode séance

Maquette 7:143. De haut en bas :

- **En-tête** : retour vers Aujourd'hui (la séance continue), nom de la séance et « Exercice 1 sur 5 », bouton de l'assistant.
- **Avancement** : barre segmentée fine, un segment par exercice.
- **Exercice en cours** : nom, cible (« 4 séries de 10 répétitions »), séries en pastilles (faite : pleine, avec une coche ; en cours : cerclée ; à venir : grise ; non synchronisée : icône d'alerte), rappel de la dernière fois.
- **Réglages** : la charge avec − et + par pas de 2,5 kg (la valeur de `LOAD_INCREMENT_KG`) ; les répétitions avec − et + par pas de 1, ou par pas de 5 s pour un exercice en secondes. Pas de réglage de charge pour un exercice au poids du corps. Toucher la valeur ouvre le clavier numérique pour une saisie directe. Les valeurs de départ sont celles d'aujourd'hui : charge proposée ou dernière charge, répétitions cibles ; elles restent d'une série à l'autre.
- **À suivre** : les autres exercices avec cible et charge proposée. Toucher un exercice en fait l'exercice en cours (machine prise : on fait un autre exercice d'abord). Un exercice terminé s'affiche replié, avec une coche et son résumé.
- **Bouton principal** en bas : « Valider la série 3 ».

Après une validation :
- la pastille se remplit et VoiceOver annonce « Série 3 enregistrée » ;
- un bandeau « Série 3 enregistrée · 82,5 kg × 10 · Annuler » reste quelques secondes au-dessus du bouton ;
- après la dernière série prévue d'un exercice, l'exercice suivant de la liste devient l'exercice en cours. Une série en plus reste possible en revenant sur l'exercice.

**Corriger une série** : toucher une pastille faite ouvre la feuille « Série 2 » (mêmes réglages, « Enregistrer »).
- Modifier réécrit la série sous le même numéro.
- Supprimer n'est proposé que pour la **dernière** série d'un exercice, et « Annuler » supprime la série qui vient d'être validée. Raison : le numéro d'une nouvelle série est le nombre de séries de l'exercice plus un. Supprimer une série du milieu ferait réutiliser le numéro d'une série existante, et l'écriture (un upsert sur séance, exercice et numéro) l'écraserait.
- Une série encore non synchronisée se supprime sur l'iPhone, dans la file locale. Une série enregistrée se supprime en base ; si la suppression échoue, elle reste affichée avec un message.
- Si une suppression rend la séance incomplète, son statut repasse de « terminée » à « partielle ».

**Fin de séance** :
- Quand toutes les séries prévues sont enregistrées, une carte « Séance terminée » (exercices, séries) remplace l'exercice en cours, avec « Revenir à Aujourd'hui ». Le statut passe à « terminée » comme aujourd'hui (`markSessionDone`).
- **« Terminer la séance »**, en bas de la liste À suivre, arrête une séance incomplète (machine prise, plus le temps), après une confirmation dans la page. Le statut reste « partielle » : « terminée » garde son sens (toutes les séries prévues). L'arrêt est noté sur l'iPhone pour la journée (comme la file des séries non synchronisées) : l'app ne rouvre plus le mode séance et Aujourd'hui affiche « Séance arrêtée » avec « Reprendre ».

**Charges aux haltères** (décision de Brayan du 29/11) : pour les exercices dont le matériel est « Haltères », la charge notée est le poids **d'un** haltère, qu'on en tienne un ou deux. L'écran le dit (« 12 kg par haltère ») ; la mention « 2 × 12 kg » des maquettes 4:2 et 7:143 est remplacée par celle-ci. Brayan ne connaît pas encore le pas des haltères de sa salle : en attendant, les boutons − et + et la charge proposée après une séance validée gardent 2,5 kg, réglés par une constante dédiée aux haltères, distincte de celle des autres exercices, à ajuster dès qu'il le connaît. La saisie directe au clavier reste toujours possible.

**Réseau** : l'enregistrement reste optimiste. Les séries non synchronisées gardent leur icône, un bandeau « 1 série en attente · Renvoyer » relance l'envoi, et la file locale survit à un rechargement (comportement actuel de `useSessionLog`).

**Assistant** (feuille) : le contexte est l'exercice en cours. Les remplaçants du catalogue s'affichent en pastilles touchables qui envoient la demande ; trois amorces (« La machine est prise », « Séance manquée », « Écart au repas ») ; un champ avec un texte d'exemple. La logique de `useChat`, les confirmations et les garde-fous ne changent pas.

### 8.4 Parcourir

Maquette 8:187.
- **Six tuiles**, dans l'ordre des couleurs : Entraînement (séances de la semaine, en pastilles), Corps (dernière pesée et tendance, mini-courbe), Protéines (jours à la cible sur 7, mini-colonnes), Sommeil (moyenne des 7 nuits), Activité (pas par jour en moyenne), Cœur (fréquence au repos en moyenne sur 7 jours).
- **Une liste** des autres mesures de la montre : distance, minutes d'exercice, heures debout, étages, VO2 max, variabilité.
- Toucher une tuile ou une ligne ouvre la page de détail correspondante.

**Détails** (tous avec retour vers Parcourir, titre avec l'icône de la catégorie, et un contrôle de période quand il y a assez de données) :

- **Entraînement** (non maquetté) : colonnes des séances faites et prévues par semaine sur 8 semaines ; puis, par exercice, la courbe de la charge (petits multiples à marqueurs) et le résumé de la dernière séance. État vide : « Vos charges apparaîtront après votre première séance. »
- **Corps** (14:615) : périodes 3 mois, 6 mois, 1 an. Carte Poids (dernière pesée et sa date, tendance en kg par semaine sur 3 semaines, courbe des pesées), carte Tour de taille (dernière valeur, écart sur 4 semaines, courbe), Mensurations (dernières valeurs et leur date), « Prochaine pesée », bouton « Nouvelle mesure ». *Révisé le 11 décembre 2026 : deux pesées par jour. La carte « Poids du matin » donne la dernière pesée du matin, et sa courbe trace la moyenne glissante sur 7 jours ; une carte « Matin et soir » donne les 7 derniers jours, pour information. Avec la balance, « Prochaine pesée » devient « Prochain tour de taille ».*
- **Nouvelle mesure** (feuille, 13:722) : poids et tour de taille obligatoires, en grands champs ; « Mensurations · facultatif » (bras, cuisse, poitrine) ; rappel qu'une saisie du jour remplace la précédente ; bouton « Enregistrer la mesure ». Validation et messages d'erreur : ceux d'aujourd'hui. *Révisé le 11 décembre 2026 : le poids, le tour de taille ou les deux, dans des bornes plausibles (30 à 250 kg, 40 à 200 cm). Le poids saisi compte comme pesée du matin avant midi, du soir après.*
- **Protéines** (13:571), ouverte aussi depuis la carte d'Aujourd'hui : anneau, boutons des repas récurrents (avec « Modifier », qui ouvre la feuille Repas récurrents), saisie libre avec l'unité « g » dans le champ, saisies du jour avec « Retirer », colonnes des 7 derniers jours (cible et plancher, jours sous la cible atténués, légende), « Déclarer un écart aujourd'hui ».
- **Sommeil** (9:291) : périodes 7 jours, 1 mois, 6 mois. La moyenne par nuit en chiffre héros, puis le graphique : une colonne par nuit sur 7 jours et sur 1 mois, une moyenne par semaine sur 6 mois ; lignes de 7 h (objectif) et 6 h (nuit courte) nommées dans la légende. Ensuite une phrase de synthèse, la nuit dernière (barre des phases et détail par phase, en durée et en pourcentage) et les horaires moyens de coucher et de lever (`sleep_start`, `sleep_end`).
- **Activité** (non maquettée) : même patron que Sommeil pour les pas (ligne des 8 000), puis les tuiles du jour pour la distance, les minutes d'exercice, les heures debout et les étages, sans interprétation.
- **Cœur** (14:739) : périodes 7 jours, 1 mois, 6 mois. Fréquence au repos et variabilité, chacune avec sa courbe et la ligne de l'habitude ; VO2 max en points avec l'écart sur 8 semaines ; une note : « Ces repères comparent vos chiffres à vos propres habitudes. Une fréquence au repos plus haute ou une variabilité plus basse signalent une récupération moins bonne, pas un problème de santé. »

### 8.5 Bilan

Maquette 10:355. De haut en bas :

- **Titre et période** (« Semaine du 23 au 29 novembre »).
- **Lecture de la semaine** : les phrases du commentaire de l'IA, dans une carte. Les états d'aujourd'hui restent, présentés dans cette carte : attente de la synchronisation avec « Établir le bilan sans attendre », analyse en cours, échec avec « Relancer l'analyse », « Lecture indisponible cette semaine ». L'analyse ne part que lorsque l'onglet Bilan est affiché : un onglet gardé en mémoire mais caché, ou un rafraîchissement en arrière-plan, ne la déclenche jamais.
- **À décider**, avec le nombre de propositions en pastille. Chaque proposition affiche sa catégorie, le changement en gros (« Passer à 3 séries de 8 à 60 kg »), le raisonnement, et trois actions : « Accepter » (bouton principal), « Refuser » (secondaire), « En discuter » (lien, ouvre l'assistant sur la proposition). Une proposition décidée garde son état (« Acceptée : nouvelle version du programme », « Refusée »).
- **Chiffres de la semaine**, en tuiles : séances, protéines (jours à la cible), **pesée de la semaine** (et non « poids moyen »), tour de taille (écart sur 4 semaines), pas, sommeil, fréquence au repos, variabilité, puis une tuile large pour la VO2 max. Une tuile concernée par un signal porte l'icône d'attention. Les lignes « données incomplètes » de la montre deviennent l'état de leur tuile. *Révisé le 11 décembre 2026 : la tuile de la pesée s'appelle « Poids du matin » (la dernière pesée du matin de la période).*
- **Points d'attention** : un signal par ligne, avec l'icône d'attention (textes de `reviewText.ts`).
- **Synchronisation** : « Montre synchronisée aujourd'hui à 08:12 », l'avertissement au-delà de 48 h et la ligne discrète au-delà de 14 jours (règles actuelles du raccord, §9.6). *Révisé le 11 décembre 2026 : l'heure s'écrit « 8 h 12 », comme partout dans l'app.*

**Avant le premier bilan** (maquette 12:620) : une carte explique que le premier bilan arrive une semaine après la première saisie (séance, protéines ou pesée), avec le bouton « Faire ma première pesée ». Pendant la première semaine de saisies, la date est connue et la carte l'annonce, comme aujourd'hui (« Votre premier bilan arrivera le 7 décembre »). Dessous, **« La semaine de votre montre »** affiche les tuiles de la montre de la période, puis une carte indique que l'entraînement, les protéines et le corps s'y ajouteront. Ce changement corrige le point bloquant de l'audit.

### 8.6 Connexion

- L'identité de l'app (icône, nom), le formulaire adresse et mot de passe, le bouton principal « Se connecter ».
- Un lien « Mot de passe oublié ? » qui déplie l'explication et le bouton du lien par e-mail.
- Les champs reconnus par le gestionnaire de mots de passe et les messages d'erreur actuels restent.

## 9. Données et calculs

### 9.1 Lectures

- **Montre** : une lecture dédiée aux vues, sur 183 jours (la période « 6 mois ») : `health_daily` (toutes les mesures de la liste blanche), `health_sleep` (durées, phases, heures de coucher et de lever), et la dernière ligne de `health_syncs` qui a apporté des mesures. Lecture seule, sous RLS, comme le bilan.
- **Le reste** : les lectures actuelles (programme, séances, séries, protéines, mesures, propositions, bilans), complétées là où une vue a besoin d'une période plus longue (courbes de charge, pesées sur un an).
- Aucune table, colonne ni politique nouvelle.

### 9.2 Calculs à ajouter dans `src/lib/domain`

Des fonctions pures, chacune testée, qui produisent les points et les chiffres affichés :

- séries quotidiennes d'une mesure de la montre sur une période, jours manquants explicites, et moyennes par semaine pour la période « 6 mois » ;
- nuits d'une période : durée, nuits courtes, moyenne, phases d'une nuit en durées et en pourcentages, horaires moyens de coucher et de lever ;
- habitude d'une mesure à une date : médiane des 28 jours précédents, à partir de 14 valeurs (constantes `BASELINE_DAYS` et `BASELINE_MIN_VALUES`, sans les dupliquer) ;
- état de récupération du jour (§9.3) ;
- protéines des 7 derniers jours et jours à la cible ;
- pesées hebdomadaires et tendance (fonctions existantes de `weight.ts`), tour de taille et écart sur 4 semaines (logique existante de `weeklyReview.ts`, sortie en fonction réutilisable) ;
- charge par séance et par exercice pour les courbes d'entraînement, séances faites et prévues par semaine ;
- avancement de la séance du jour et choix de l'exercice en cours ;
- choix du titre-phrase d'Aujourd'hui et de la valeur de chaque pastille (§8.2) ;
- étapes de « Pour bien démarrer ».

Les fonctions existantes sont réutilisées plutôt que réécrites : `latestPerDay`, `weightTrend`, `weekStats`, `healthStats`, `detectSignals`, `syncState`, `nextLoad`, `summarizeHistory`, `doneDays`, `plannedDays`, `dailyProtein`, `isTargetMet`. Les seuils restent les constantes exportées existantes.

### 9.3 État de récupération (mon arbitrage)

Calculé chaque jour, avec les seuils des signaux hebdomadaires du raccord :

- **« Moins bonne »** si au moins un : la nuit dernière fait moins de 6 h (`SHORT_NIGHT_HOURS`) ; la fréquence au repos moyenne des 3 derniers jours dépasse l'habitude d'au moins 5 bpm (`RESTING_HR_RISE_BPM`) ; la variabilité moyenne des 3 derniers jours est inférieure ou égale à 80 % de l'habitude (`HRV_DROP_RATIO`). L'habitude est la médiane des 28 jours qui précèdent ces 3 jours.
- **« Bonne »** sinon.
- **« — »** avec « Pas assez de données » quand ni la nuit ni l'habitude ne sont disponibles.

L'état s'affiche toujours avec son icône et son mot, et la phrase de la carte donne les chiffres qui l'expliquent. Il ne remplace pas les signaux du bilan ni le garde-fou de récupération : il ne fait que les montrer au jour le jour.

### 9.4 IA

Rien ne change : `/api/chat` et `/api/review` reçoivent les mêmes contextes, résumés et signaux. Les titres-phrases, l'état de récupération et les phrases des cartes sont calculés par le code, sans appel au modèle.

## 10. Accessibilité et ergonomie sur iPhone

- Contrastes : texte au moins 4,5:1, contours des champs et des composants au moins 3:1, dans les deux thèmes (jetons du §7.1).
- Taille du texte d'iOS respectée (§7.2) ; mise en page qui tient jusqu'à la taille « Très grande » sans texte coupé.
- VoiceOver : annonces de statut pour une série enregistrée ou annulée, un repas ajouté ou retiré, une mesure enregistrée ; squelettes de chargement annoncés ; focus placé dans chaque feuille à l'ouverture et rendu à son déclencheur à la fermeture ; graphiques résumés (§7.4) ; onglet courant annoncé.
- Cibles de toucher d'au moins 44 × 44 pt ; actions fréquentes en bas de l'écran.
- Clavier : évité en séance grâce aux boutons − et + ; quand un champ s'ouvre, l'écran se cale sur la zone visible au-dessus du clavier (`visualViewport`), y compris dans les feuilles.
- Barre d'état : le contenu passe dessous aux couleurs de l'app (`apple-mobile-web-app-status-bar-style` réglé en `black-translucent`, `viewport-fit=cover`, marges `safe-area-inset-*`), pour qu'aucune bande claire ne s'affiche au-dessus du thème sombre. À vérifier sur l'iPhone.
- `prefers-reduced-motion` : aucune animation de transition ni de remplissage.

## 11. Tests et vérification

- **Calculs** : chaque fonction nouvelle du §9.2 est écrite en commençant par ses tests (cas nominal, jours manquants, données insuffisantes, bornes des seuils).
- **Graphiques** : tests de rendu qui vérifient le résumé lu par VoiceOver, les libellés, les lignes de référence et l'absence de calcul métier.
- **Écrans** : chaque test d'écran actuel (App, AppDate, LoginPage, PasswordForm, ChatPanel, MeasurementsPage, NutritionPage, WeeklyReviewPage, SessionPage, smoke : 87 tests) est réécrit pour la nouvelle interface en gardant ce qu'il vérifie. Les tests de calcul, d'accès aux données et de hooks (337) restent tels quels, sauf changement de comportement voulu (correction de série).
- **Seuil** : la suite reste entièrement au vert et le nombre de tests ne descend pas sous 424. `tsc -b`, la construction et `oxlint` passent sans erreur.
- **Vérification visuelle** : chaque écran est comparé à sa maquette dans le navigateur intégré, à la taille d'un iPhone, en clair et en sombre, avec les vraies données du compte de Brayan, connecté par lui-même.
- **Validation sur l'iPhone** : par Brayan, sur le serveur de développement ouvert sur le réseau local (le chat et l'analyse du bilan, qui passent par les fonctions Vercel, n'y fonctionnent pas). Un déploiement de prévisualisation Vercel, qui n'est pas la production, permettrait de tout tester ; il ne se fait qu'avec son accord.

## 12. Mise en œuvre et livraison

- Branche `refonte-interface`, partie de `master` (55a4d61), dans la copie de travail `.claude/worktrees/refonte-interface`.
- Pas de commit sans demande de Brayan ; pas de mise en production sans son accord explicite.
- Séquencement suggéré :
  1. Jetons, typographie et composants de base (barre d'onglets, cartes, boutons, feuilles, icônes), coquille de navigation à trois onglets.
  2. Lectures de la montre et calculs du §9.2.
  3. Composants de graphique.
  4. Aujourd'hui, avec ses états vides et « Pour bien démarrer ».
  5. Mode séance, avec la correction de série.
  6. Parcourir et ses pages de détail, feuilles Nouvelle mesure et Repas récurrents.
  7. Bilan, y compris l'état avant le premier bilan.
  8. Connexion et Profil.
  9. Passe d'accessibilité, vérification visuelle, validation sur l'iPhone.

## 13. Les constats de l'audit et leur traitement

| Constat (gravité) | Réponse |
|---|---|
| Données de la montre invisibles (bloquant) | Montre sur Aujourd'hui, dans Parcourir et dans le Bilan dès qu'elle a envoyé des données (§8.2, 8.4, 8.5) |
| Pas de lecture au jour le jour de la montre (majeur) | Cartes Sommeil, Récupération et Pas d'Aujourd'hui |
| Mesures stockées jamais montrées (majeur) | Phases dans Sommeil ; distance, minutes d'exercice, heures debout, étages dans Activité |
| Aucune vue qui résume la journée (majeur) | Aujourd'hui : pastilles, titre-phrase, cartes |
| Onglets qui se rechargent à vide (majeur) | Mémoire des onglets, squelettes (§8.1) |
| Compte sous chaque onglet (majeur) | Feuille Profil derrière l'icône (§8.1) |
| Série erronée non corrigeable (majeur) | Annuler, modifier, supprimer la dernière série (§8.3) |
| On perd sa place en séance (majeur) | Mode séance : pastilles, exercice en cours, liste repliée, avancement |
| Charge modifiable seulement au clavier (majeur) | Boutons − et + (§8.3) |
| Protéines sans repère visuel (majeur) | Anneau, cible et plancher |
| État vide des protéines qui renvoie à un bloc fermé (majeur) | État vide avec bouton, feuille Repas récurrents, « Pour bien démarrer » |
| Formulaire de mesure permanent (majeur) | Feuille Nouvelle mesure, carte Pesée de la semaine |
| Attente du premier bilan réduite à une phrase (majeur) | Carte d'explication et semaine de la montre (§8.5) |
| Chiffres du bilan en phrases (majeur) | Tuiles (§8.5) |
| Champs de saisie peu visibles (majeur) | Contour `ligne/contour` à 3:1 et plus |
| Taille du texte d'iOS ignorée (majeur) | Typographie en `rem` sur la taille système (§7.2) |
| Actions fréquentes loin du pouce (majeur) | Bouton principal en bas, retour en haut seulement |
| Pavé décimal sans touche Valider (majeur) | Boutons − et + ; clavier en secours |
| Mineurs (barre d'onglets en texte, date absente, assistant répété, chiffres trop petits, retour de validation, jour de repos vide, feuille sans geste, focus, remplaçants en texte, historique des protéines, écart trop visible, champs serrés, tour de taille sans courbe, courbe minimale, ordre du bilan, « poids moyen », fraîcheur de la montre, lien par e-mail, textes trop petits, annonces VoiceOver, graphique muet, gestes) | Traités dans les §7 et §8, aux endroits correspondants |
| À vérifier sur iPhone : clavier sur la feuille de l'assistant, barre d'état en sombre | §10, vérifiés pendant la validation sur l'iPhone |

## 14. Choix laissés au builder

- Le mécanisme de navigation (hash, état et History API…), tant que le retour système et le rechargement se comportent comme au §8.1.
- La structure des composants et la façon de garder les données des onglets en mémoire.
- Le dessin des squelettes de chargement et des transitions, dans le respect de `prefers-reduced-motion`.
- Le tracé exact des icônes, en partant des SVG de Figma.
- Les libellés exacts des états vides et des annonces, dans le ton des textes actuels (vouvoiement, phrases courtes, des chiffres plutôt que des adjectifs).

## 15. Mes arbitrages, à vérifier par Brayan

Ces choix ne viennent pas de Brayan ; il peut les corriger :

1. La palette par catégorie (§7.1) et le bleu pour les actions.
2. Le bouton principal en encre (noir en clair, blanc en sombre) plutôt qu'en couleur.
3. La règle de l'état de récupération (§9.3), en mots et sans note chiffrée.
4. Les règles du titre-phrase (§8.2).
5. La correction de série : annuler, modifier, supprimer seulement la dernière (§8.3).
6. Le passage automatique à l'exercice suivant après la dernière série prévue, et la possibilité de choisir l'exercice en cours.
7. L'ouverture directe en mode séance quand une séance est en cours.
8. La carte « Pesée de la semaine » après 7 jours sans pesée, sans jour de pesée imposé.
9. Les périodes des pages de détail (7 jours, 1 mois, 6 mois ; 3 mois, 6 mois, 1 an pour le corps).
10. L'Inter dans les maquettes Figma, la police système dans l'app.
11. Pendant la montée en charge, un jour du programme pas encore prévu est un jour de repos, avec « Faire la séance du jour » en option (§8.2).
12. « Terminer la séance » laisse le statut à « partielle », l'arrêt est noté sur l'iPhone pour la journée, et l'ouverture directe en mode séance s'arrête 2 heures après la dernière série (§8.1, §8.3).
13. Le bouton de l'assistant dans l'en-tête d'Aujourd'hui, disponible tous les jours (§8.1).
14. La carte « Bilan de la semaine » annonce le bilan sans jamais l'établir en arrière-plan (§8.2).

## Annexe A — Tracés des icônes

Chaque icône est un SVG `width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"` contenant :

```
seance        <path d="M6.5 7.5v9M3.5 10v4M17.5 7.5v9M20.5 10v4M6.5 12h11"/>
proteines     <path d="M7 3v7a2 2 0 0 0 4 0V3M9 12v9M17 21V3c-2 1-3.5 3.5-3.5 7 0 1.5.8 2.5 2 2.5H17"/>
corps         <rect x="4" y="4" width="16" height="16" rx="4"/><path d="M8.5 10a4.5 4.5 0 0 1 7 0M12 10.5l1.5-2"/>
activite      <path d="M8.5 3.5c1.6 0 2.4 1.7 2.4 3.8s-1 3.7-2.4 3.7-2.4-1.6-2.4-3.7S6.9 3.5 8.5 3.5zM6.6 14h3.8v1.6a1.9 1.9 0 0 1-3.8 0zM15.5 7.5c1.6 0 2.4 1.7 2.4 3.8s-1 3.7-2.4 3.7-2.4-1.6-2.4-3.7.8-3.8 2.4-3.8zM13.6 18h3.8v.6a1.9 1.9 0 0 1-3.8 0z"/>
sommeil       <path d="M19.5 14.6A8 8 0 1 1 9.4 4.5a6.4 6.4 0 0 0 10.1 10.1z"/>
coeur         <path d="M12 20s-7.5-4.5-7.5-10.2A4.2 4.2 0 0 1 12 7.3a4.2 4.2 0 0 1 7.5 2.5C19.5 15.5 12 20 12 20z"/>
recuperation  <path d="M4.5 16a7.5 7.5 0 1 1 15 0"/><path d="M12 16l3.2-4.2"/>
aujourdhui    <rect x="4" y="5" width="16" height="15" rx="3.5"/><path d="M8 3v3.5M16 3v3.5M4 10h16M9.5 15l1.8 1.8 3.4-3.6"/>
parcourir     <rect x="4" y="4" width="6.8" height="6.8" rx="2"/><rect x="13.2" y="4" width="6.8" height="6.8" rx="2"/><rect x="4" y="13.2" width="6.8" height="6.8" rx="2"/><rect x="13.2" y="13.2" width="6.8" height="6.8" rx="2"/>
bilan         <rect x="4.5" y="3" width="15" height="18" rx="3.5"/><path d="M8.5 16.5v-3M12 16.5V9M15.5 16.5v-5"/>
chevron       <path d="m9.5 6 6 6-6 6"/>
retour        <path d="m14.5 6-6 6 6 6"/>
plus          <path d="M12 5.5v13M5.5 12h13"/>
moins         <path d="M5.5 12h13"/>
assistant     <path d="M5 18.5V6.5a2.5 2.5 0 0 1 2.5-2.5h9A2.5 2.5 0 0 1 19 6.5v7a2.5 2.5 0 0 1-2.5 2.5H8.3z"/><path d="M9 9.5h6M9 12.5h3.5"/>
fermer        <path d="M7 7l10 10M17 7 7 17"/>
coche         <path d="m5.5 12.5 4.2 4.2 8.8-9.2"/>
annuler       <path d="M9 13.5 4.5 9 9 4.5"/><path d="M4.5 9H14a5.5 5.5 0 0 1 0 11h-2"/>
etincelle     <path d="M12 3.5c.7 4.3 2.4 6 6.5 6.6-4.1.6-5.8 2.4-6.5 6.6-.7-4.2-2.4-6-6.5-6.6 4.1-.6 5.8-2.3 6.5-6.6zM18.5 15.5c.3 1.6.9 2.2 2.5 2.5-1.6.3-2.2.9-2.5 2.5-.3-1.6-.9-2.2-2.5-2.5 1.6-.3 2.2-.9 2.5-2.5z"/>
attention     <path d="M12 4.5 3 19.5h18z"/><path d="M12 10v4.2M12 16.9v.2"/>
profil        <circle cx="12" cy="8.5" r="3.5"/><path d="M5 19.5c1.2-3 3.8-4.5 7-4.5s5.8 1.5 7 4.5"/>
```
