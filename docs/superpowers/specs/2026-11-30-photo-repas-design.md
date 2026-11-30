# Conception — Protéines d'un repas en photo

**Date :** 30 novembre 2026
**Auteur :** Brayan (conception avec Claude)
**Statut :** conception approuvée par Brayan le 30/11/2026 (« Oui, allez-y ») ; les choix du builder sont marqués *(choix du builder)*.

---

## 1. Intention et pourquoi

Brayan suit ses protéines (cible 120 g, plancher 100 g). Pour un repas récurrent, un bouton suffit ; pour un repas ponctuel, il doit taper des grammes de protéines, ce qu'il ne sait pas faire de tête pour un plat composé. Son exemple : une croziflette aux lardons végétaux. Tout est mélangé sous le reblochon gratiné, et au moment du repas il ne sait dire que « fromage, oignons, gras, grosse quantité ».

Il veut que l'app fasse le calcul : une photo de l'assiette prise avec l'iPhone, quelques mots quand la photo ne montre pas tout (« 150 g de poulet sous la sauce »), une estimation des protéines, qu'il confirme ou corrige avant l'ajout à sa journée.

La conception d'origine prévoyait déjà une saisie libre où « l'IA estime une fourchette et enregistre la borne basse » (spec §11) ; elle n'a jamais été construite. La photo en est la version aboutie.

## 2. Objectifs

- Estimer les protéines d'un repas à partir d'une photo et de précisions facultatives, en quelques secondes.
- Montrer comment l'estimation est faite : le plat, le détail par aliment, la fourchette, ce que la photo ne permet pas de voir.
- Laisser Brayan confirmer, corriger le chiffre, ou ajouter une précision et relancer, avant tout ajout.
- Inscrire le repas confirmé dans sa journée comme n'importe quel autre repas.

## 3. Non-objectifs

- Calories, lipides, glucides : l'app ne suit que les protéines (spec §3 et §7.3, décision du 30/11 « expliquer sans chiffrer »). Le « gras » qu'il remarque n'est pas compté.
- Lecture de l'étiquette d'un produit emballé, estimation en texte seul sans photo, code-barres : plus tard, si le besoin vient.
- Conservation des photos.
- Questions-réponses avec l'IA avant l'estimation.

## 4. Anti-objectifs

- **Une saisie plus longue que le repas.** Photo, quelques mots facultatifs, un geste pour ajouter.
- **Une précision affichée qu'on n'a pas.** Un chiffre unique au gramme près ferait croire à une mesure : l'estimation reste une fourchette, plus large quand il y a plus d'inconnues.
- **Un repas ajouté sans son accord.** Rien n'est écrit en base avant son geste.
- **Surestimer ses protéines.** Le chiffre proposé est la borne basse : mieux vaut viser un peu plus.

## 5. Contraintes

| Contrainte | Origine |
|---|---|
| Corps d'une requête Vercel limité à 4,5 Mo ; une photo d'iPhone dépasse souvent cette taille | Plateforme |
| Clé API côté serveur uniquement ; relais authentifié par le jeton Supabase | Spec §5, couche IA |
| Coût API au minimum | Spec §5 |
| iPhone 16 Pro, Safari, app ajoutée à l'écran d'accueil | Spec §5 |
| L'écran Protéines vit dans la refonte, pas encore commitée | Refonte en production depuis la copie de travail |

## 6. Approches

| Approche | Verdict |
|---|---|
| **A. Photo + précisions → une estimation, confirmée ou corrigée** | **Retenue.** Une seule étape, et la précision s'ajoute quand il la connaît. |
| B. Questions-réponses avec l'IA avant l'estimation | Écartée : plus précise sur le papier, mais plus longue, et Brayan n'aurait souvent pas les réponses (« grosse quantité »). |
| C. Saisie en texte seul (spec §11 d'origine) | Écartée pour l'instant : elle perd la taille de la portion, que la photo montre. Le serveur pourrait l'accepter plus tard sans refonte. |

## 7. Décisions de Brayan (30/11/2026)

1. Parcours de l'approche A, avec la borne basse proposée par défaut, modifiable, et « relancer » après une précision.
2. **Modèle : Claude Sonnet 5.5**, environ 1,5 centime par photo. Haiku 5.5 (0,1 centime) se tromperait davantage sur les plats mélangés.
3. **Photos non gardées** : analysées puis oubliées ; seuls le nom du plat et les grammes restent.
4. **Seulement les protéines.**

## 8. Parcours

1. Sur la carte Protéines (Aujourd'hui) et dans le détail Protéines, un bouton « Photo d'un repas » ouvre le choix de l'iPhone : prendre une photo ou en choisir une.
2. Une feuille montre la photo, un champ « Précisions (facultatif) » avec un exemple (« 150 g de poulet sous la sauce ») et le bouton « Estimer ».
3. L'app réduit la photo sur le téléphone, l'envoie avec les précisions, et affiche « Estimation… ».
4. Résultat :
   - le nom du plat, modifiable (il sera le libellé du repas) ;
   - le détail par aliment : « Reblochon · environ 80 g · 16 g de protéines » ;
   - la fourchette : « 28 à 38 g de protéines » ;
   - une phrase sur ce que la photo ne permet pas de voir ;
   - le chiffre à ajouter, prérempli avec la borne basse, modifiable.
5. « Ajouter 28 g » inscrit le repas dans la journée ; « Relancer » refait l'estimation après une précision ajoutée ; « Annuler » ferme sans rien écrire.
6. Photo sans repas : « Je ne vois pas de repas sur cette photo. » Échec du service : message et possibilité de réessayer, la photo et les précisions restent dans la feuille.

## 9. Conception technique

### 9.1 Serveur — `POST /api/meal-photo`

- **Authentification** comme `/api/chat` : jeton Supabase vérifié (JWKS) avant toute lecture du corps et tout appel payant, sinon 401.
- **Corps** (JSON) : `image` (JPEG, PNG ou WebP en base64), `mediaType`, `note` (facultative, 300 caractères au plus). Validé par Zod ; image de 3 Mo au plus en base64 et dont les premiers octets correspondent au type annoncé, sinon 400 *(choix du builder)*.
- **Appel** : palier `expert` de `callModel` (Sonnet 5.5, effort bas), un message utilisateur fait de l'image et des précisions, sortie structurée. Consignes : reconnaître le plat, partir de sa recette habituelle, estimer la quantité de chaque aliment protéiné d'après la portion visible et les précisions (qui priment), calculer avec les repères de protéines de la fiche d'expert (ou la table Ciqual), donner une fourchette honnête, dire ce qui manque ; jamais de calories, de lipides ni de glucides.
- **Sortie du modèle** : `isMeal`, `dish`, `items[{ food, grams, proteinG }]`, `lowG`, `highG`, `unseen`.
- **Contrôles en code** *(choix du builder)* :
  - grammes et protéines de chaque aliment positifs et vraisemblables (aliment ≤ 2 000 g, protéines ≤ 300 g), fourchette ordonnée et ≤ 300 g ; sinon la sortie est écartée ;
  - si la somme des aliments sort de la fourchette, la fourchette est élargie pour la contenir, pour que le détail et le total ne se contredisent pas ;
  - texte qui parle de calories ou de médical : la phrase « ce qui manque » est retirée ; un nom de plat ou d'aliment fautif écarte la sortie ;
  - valeurs arrondies au gramme ; chiffre proposé = borne basse.
- **Réponses** : 200 `{ estimate }` ; 200 `{ estimate: null, message }` quand la photo ne montre pas de repas ; 502 quand le modèle échoue ou que sa sortie est écartée ; 400 et 401 comme ci-dessus.
- **Ni photo ni précision au journal** : seulement le nombre de tokens et le motif d'un rejet *(choix du builder)*. Aucune écriture en base.

### 9.2 Client (avec l'écran)

- Choix de la photo par `<input type="file" accept="image/*">` (iOS propose appareil photo et photothèque).
- Réduction sur le téléphone : décodage (`createImageBitmap`, orientation comprise), plus grand côté ramené à 1 568 px, réencodage JPEG qualité 0,85 par un canevas *(choix du builder)* : environ 300 à 600 ko, assez pour reconnaître les aliments, loin des 4,5 Mo.
- `mealPhotoApi.estimate()` sur le modèle de `chatApi.ask` (jeton de la session, erreur si réponse non OK).
- L'ajout passe par `addMeal({ label, grams })` de `useNutritionDay` : aucune nouvelle table, aucune migration.

### 9.3 Écran

Dans la refonte, après son commit : bouton dans `ProteinCard` (à côté de « Autre repas ») et dans la carte « Autre repas » de `ProteinDetail` ; nouvelle feuille `MealPhotoSheet` dans le style des feuilles existantes (`QuickMealsSheet`, `NewMeasurementSheet`).

## 10. Coût

Image d'environ 1 600 tokens à 1 568 px, consignes et repères d'environ 1 500 tokens, sortie de quelques centaines : environ 1,5 centime par estimation avec Sonnet 5.5 ; une relance coûte autant. Deux photos par jour : moins d'un euro par mois.

## 11. Tests

- **Serveur** (`tests/api/mealPhoto.test.ts`, modèle simulé) : 401 sans jeton ; 400 sur corps invalide, image trop lourde ou d'un autre type ; l'image et les précisions partent au palier `expert` ; estimation mise en forme (arrondis, borne basse) ; fourchette élargie quand le détail en sort ; « pas un repas » ; sorties hors bornes, tronquées ou refusées écartées en 502 ; phrase sur les calories retirée ; aucune image ni précision dans les journaux.
- **Client et écran**, avec l'écran : réduction de la photo (fonction de calcul des dimensions testée à part), appel au serveur, feuille (estimation, modification du chiffre, ajout, relance, annulation, erreurs).

## 12. Séquencement

1. Serveur et tests, tout de suite, sur la branche `agent-expert` (ne touche pas aux fichiers de la refonte).
2. Client et écran, sur la refonte une fois commitée.
3. Mise en production avec l'agent expert, après le commit de la refonte et l'accord de Brayan.

## 13. Choix laissés au builder, et mes arbitrages

- Nom de la route : `/api/meal-photo`.
- Bornes de vraisemblance et taille maximale de l'image (§9.1), dimensions de réduction (§9.2).
- Fourchette élargie plutôt que rejet quand le détail en sort.
- Libellé du repas ajouté : le nom du plat, modifiable ; pas de mention « photo ».
- Pas de nouvelle tentative automatique au-delà de celle du palier `expert`.
