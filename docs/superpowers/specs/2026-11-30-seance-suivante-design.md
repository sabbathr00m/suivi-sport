# Séance suivante — conception (30/11/2026)

## Intention

Brayan s'entraîne des jours qui changent d'une semaine à l'autre (« ça change »). Aujourd'hui :
- chaque séance du programme est attachée à un jour, du lundi au jeudi (`program_days.weekday`) ;
- la montée en charge suit des jours fixes : lundi et mercredi en semaines 1 et 2, puis lundi, mercredi et jeudi.

Il veut pouvoir s'entraîner n'importe quel jour, sans s'en tenir au « L M » prévu. Il a choisi la séance suivante : l'app propose toujours la prochaine séance du programme, quel que soit le jour.

## Approches

1. **Séance suivante (retenue).** Les séances s'enchaînent dans l'ordre du programme ; la montée en charge devient un nombre de séances par semaine. Elle ne demande rien à Brayan et ne change pas la base. Elle perd les jours prévus à l'avance, donc les rappels du type « séance jeudi ».
2. **Planifier chaque semaine.** Brayan coche ses jours chaque lundi. Elle garde les jours prévus et la mention « manquée ». Mais c'est une corvée hebdomadaire, à refaire dès que la semaine bouge, et il faut une nouvelle table.
3. **Jours fixes choisis une fois.** Écartée : ses jours changent.

## Ce qui change

### L'ordre des séances
- L'ordre est celui des séances du programme actif, triées par leur numéro de jour actuel (1 à 4) : bas du corps A, haut du corps A (poussée), bas du corps B, haut du corps B (tirage), puis on recommence. La colonne `weekday` reste dans la base ; elle ne sert plus que d'ordre.
- La séance suivante est celle qui suit la dernière séance de programme faite ou commencée (statut `done` ou `partial`). Les séances déclarées manquées ne comptent pas. Sans séance, c'est le bas du corps A.
- Une séance commencée aujourd'hui garde sa séance de programme jusqu'au bout. Il reste une séance par jour au plus, comme avant.

### L'objectif de la semaine (la montée en charge en nombre)
- La semaine va du lundi au dimanche, heure de Paris. La semaine 1 est celle de la première séance du programme ; avant elle, les règles de la semaine 1 valent.
- Objectif : 2 séances en semaines 1 et 2, 3 en semaines 3 et 4, puis autant que de séances au programme (4).
- Choix de conception, proposé à Brayan sans objection de sa part : la montée en charge suit l'ordre du programme. Il fait donc aussi du haut du corps dès la semaine 1, au lieu des seules séances du bas du corps (lundi et mercredi). `docs/programme-muscu-4j.md` est mis à jour dans ce sens.

### Aujourd'hui
- **Objectif pas atteint, aucune séance aujourd'hui :** « Prochaine séance : bas du corps B », avec le nombre d'exercices et la progression notable, et « Commencer la séance » en bouton principal. La « Journée de récupération » et la séance « hors plan » disparaissent.
- **Objectif atteint :** « Objectif de la semaine atteint », avec la prochaine séance, et « Faire une séance en plus » en bouton secondaire. La récupération moins bonne garde son titre ce jour-là, comme aujourd'hui.
- **Première séance :** « Première séance : bas du corps A », avec la phrase sur les charges confortables, et « Commencer la séance ».
- **Séance en cours, arrêtée ou terminée :** inchangé.
- **Bande de la semaine :** les 7 jours (L M M J V S D), cochés quand une séance y a été faite, aujourd'hui entouré, et « X sur N » à droite (N = objectif). Les états « manquée » et « à venir » par jour disparaissent.
- **Pastille Séance :** « À faire » tant que l'objectif n'est pas atteint, « Repos » une fois atteint ; le reste est inchangé.

### Mode séance
- Il charge la séance commencée aujourd'hui, sinon la séance suivante. Il ne charge plus la séance du jour de la semaine.
- Séries, file d'attente et charges proposées sont inchangées : les charges suivent l'exercice, pas le jour.
- Les vieilles séries en attente sans séance de programme gardent leur repli sur le jour de la semaine. Brayan n'en a aucune.

### Parcourir et détail Entraînement
- La tuile affiche « X sur N séances cette semaine », avec la même bande de 7 jours.
- Le graphique des séances par semaine compare les séances faites à l'objectif de chaque semaine.

### Bilan
- **Décision de Brayan du 30/11, après relecture :** tout le Bilan porte sur la dernière semaine complète, du lundi au dimanche, quel que soit le jour d'ouverture. Cela vaut pour les séances, les protéines, la pesée, la montre et les signaux de protéines et de santé. Avant, il portait sur les 7 jours précédant l'ouverture. Avec des jours qui bougent, ces 7 jours mêlaient deux semaines et leurs objectifs (« 2 sur 4 » alors que tout était fait, « 2 sur 1 » la première semaine). Un Bilan ouvert le lundi ne change pas.
- La tuile Séances affiche « X sur N », où N est l'objectif de cette semaine (0 avant la première séance).
- Signal d'assiduité (`low_adherence`) :
  - période : les deux dernières semaines complètes (du lundi au dimanche) ;
  - calcul : séances faites, comparées à la somme des objectifs des deux semaines ;
  - seuil inchangé (75 %) ;
  - il faut deux semaines complètes de programme.
  Le résumé envoyé à l'analyse garde les mêmes champs (`done`, `planned`, `rate`, `windowDays`).

### Assistant
- L'action « déclarer la séance du jour manquée » n'a plus de sens. Elle est retirée de l'assistant (`api/chat.ts`, consigne 3) et de l'app (`useChat`).
- La session « Agent IA expert et protéines d'une photo de repas » retravaille `api/chat.ts` : ce retrait se fait avec elle, soit elle l'intègre, soit il vient après elle.

## Ce qui ne change pas

- La base : aucune migration.
- Les versions du programme et les propositions du Bilan (charges, remplacements).
- La progression des charges et la saisie en séance.

## Non-objectifs

- Choisir une autre séance que la suivante. C'est possible plus tard, si le besoin vient.
- Les rappels de jour de séance.
- Deux séances le même jour.

## Tests

- **Domaine :**
  - ordre et séance suivante : aucune séance, après chacune, séance du jour en cours, séances manquées ignorées, programme vide ;
  - objectif par semaine : avant la première séance, semaines 1 à 5 ;
  - progression de la semaine ;
  - assiduité sur deux semaines complètes.
- **Écrans :**
  - Aujourd'hui (modèle et vue) ;
  - séance chargée par le mode séance ;
  - tuile et détail de Parcourir ;
  - tuile Séances du Bilan.

## Mise en ligne

La production sert la refonte depuis le 30/11 au soir. Ce changement y part après l'accord de Brayan, de la même façon.
