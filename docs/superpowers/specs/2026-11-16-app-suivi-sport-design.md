# Conception — App de suivi musculation & alimentation

**Date :** 16 novembre 2026
**Auteur :** Brayan (conception avec Claude)
**Statut :** à valider

---

## 1. Intention et pourquoi

Brayan reprend la musculation après une longue interruption : 4 séances par semaine, du lundi au jeudi, 19h–20h, en salle. Objectif de perte de poids en conservant la masse musculaire.

Il ne veut pas un carnet de plus. Il veut un suivi **qui évolue avec lui** : qui repère ses progrès et ses blocages, et ajuste le programme en conséquence.

La valeur du produit n'est pas dans l'enregistrement des données, c'est dans leur **croisement**. Une stagnation au développé couché n'a pas le même sens selon qu'elle s'accompagne d'une cible protéines atteinte ou manquée. C'est ce lien que l'app doit faire, et que ne fait aucun tracker classique.

Application mono-utilisateur, à usage strictement personnel.

---

## 2. Objectifs

- Saisir les charges en séance en quelques secondes, debout entre deux machines
- Suivre l'apport en protéines quotidien, sans friction
- Suivre poids et mensurations, affichés en tendance et non en points bruts
- Produire un bilan hebdomadaire assorti de **propositions d'ajustement que Brayan valide**
- Offrir un assistant conversationnel pour trois usages précis : demander un exercice de remplacement, déclarer un écart alimentaire, déclarer une séance manquée

## 3. Non-objectifs

- Pas de suivi calorique ni de macros complètes
- Pas de multi-utilisateur, pas de comptes tiers, pas de partage social
- Pas d'application native ni de passage par l'App Store
- Pas de fonctionnement hors-ligne dans la première version
- Pas de scan de code-barres dans la première version
- ~~Pas de synchronisation avec Apple Santé~~ — *révisé le 29 novembre 2026 : Brayan veut les données de son Apple Watch dans le bilan ; voir `docs/superpowers/specs/2026-11-29-raccord-apple-sante-design.md`.*

## 4. Anti-objectifs

Ce qui ferait échouer le projet même si tout fonctionne techniquement :

- **Une saisie plus longue que l'entraînement.** C'est la cause d'abandon n°1 de ce type d'app. Chaque écran doit être jugé à cette aune.
- **Un programme qui change trop souvent.** Un débutant progresse en répétant les mêmes mouvements avec plus de charge. Une app qui reprogramme chaque semaine dessert son utilisateur.
- **Des conseils non ancrés dans les données.** Si l'IA produit des recommandations génériques qu'on pourrait lire n'importe où, le projet n'a pas d'intérêt.
- **La perte de l'historique.** L'historique *est* le produit.

## 5. Contraintes

| Contrainte | Origine |
|---|---|
| Hébergement gratuit, rien à auto-héberger | Le ThinkCentre M83 n'est plus en état ; Brayan ne souhaite plus auto-héberger |
| Cible : iPhone 16 Pro, Safari, ajouté à l'écran d'accueil | Son téléphone |
| La clé API Anthropic ne doit jamais atteindre le navigateur | Elle serait extractible du bundle |
| Authentification réelle, pas de mot de passe en dur | Données de santé personnelles |
| Coût API à maintenir au minimum | Projet personnel |
| Temps de développement limité | Brayan démarre un CDD au CNRS |

---

## 6. Approches

| Approche | Verdict |
|---|---|
| **A. Vercel + Supabase** — front React/Vite sur Vercel, fonctions serverless pour les appels IA, Supabase pour Postgres et l'auth | **Retenue.** Gratuit, stack déjà connue de Brayan (React/Vite), clé API isolée côté serveur, auth fournie plutôt que réimplémentée |
| B. Cloudflare Pages + Workers + D1 | Écartée. Free tier excellent, mais D1 plus limité que Postgres et authentification à écrire soi-même, pour un gain nul |
| C. PWA auto-hébergée sur le M83 derrière WireGuard | Écartée. Était la meilleure option tant que le serveur fonctionnait ; le matériel est HS et Brayan ne veut plus auto-héberger |
| D. React Native / Expo | Écartée. Vraie app native et accès à Apple Santé, mais installation sur iPhone personnel = resignature tous les 7 jours, ou 99 €/an de compte développeur Apple |

**Décision : approche A.**

---

## 7. Décisions de conception

Prises explicitement pendant la conception :

1. **Proposition validée, jamais d'ajustement automatique.** L'app détecte, propose, explique son raisonnement ; Brayan accepte ou refuse.
2. **Le refus est une donnée.** Trois refus de la même proposition et l'app cesse de la formuler.
3. **Protéines uniquement** côté alimentation. Pas de calories, pas de glucides, pas de lipides.
4. **Online-only** au départ. L'écriture doit être optimiste pour qu'un réseau instable en salle ne fasse pas perdre une série.
5. **Deux modes distincts** — le mode séance (rapide, réactif) et le bilan hebdomadaire (analytique). Deux interfaces, deux patterns d'appel à l'IA.
6. **Routage des modèles.** Un modèle rapide et économique pour le conversationnel en séance ; un modèle plus capable uniquement pour l'analyse hebdomadaire. Gain de coût d'un ordre de grandeur.
7. **Le poids s'affiche pesée par pesée, une fois par semaine.** Décision de Brayan du 29 novembre 2026, qui remplace la moyenne glissante sur 7 jours prévue au départ : avec une seule pesée par semaine, cette moyenne ne serait que la pesée elle-même. L'écran Mesures montre donc la dernière pesée et sa date, la courbe des pesées et la tendance sur les trois dernières semaines. L'intention ne change pas : pas de variation au jour le jour, qui est du bruit et décourage.

   *Complété le 11 décembre 2026 : Brayan se pèse deux fois par jour, la balance écrit dans Apple Santé. La référence est le poids du matin (la première pesée de la balance avant midi, ou la dernière saisie à la main de la matinée) ; la courbe et la tendance suivent sa moyenne glissante sur 7 jours (§9), et le soir s'affiche pour information. Toujours aucun écart d'un jour à l'autre affiché.*

---

## 8. Modèle de données

Tables Postgres (Supabase) :

| Table | Rôle |
|---|---|
| `profile` | Taille, cible protéines quotidienne, rythme de perte visé |
| `exercises` | Catalogue : nom, groupe musculaire, matériel requis, exercices alternatifs |
| `program_versions` | **Le programme est versionné.** Chaque proposition acceptée crée une version |
| `program_days` | Les jours du programme (lundi bas du corps, mardi haut, etc.) |
| `program_exercises` | Exercice, séries et reps cibles, ordre, rattaché à une version |
| `sessions` | Date, jour de programme, statut (faite / partielle / manquée), motif si manquée |
| `session_sets` | Session, exercice, n° de série, charge, reps réalisées |
| `nutrition_days` | Date, protéines estimées, cible atteinte, écart déclaré |
| `measurements` | Date, poids, tour de taille, et optionnellement bras / cuisse / poitrine |
| `proposals` | Date, type, contenu, raisonnement, statut (en attente / acceptée / refusée) |
| `chat_messages` | Historique conversationnel, rattaché le cas échéant à une proposition |

Le versionnement du programme est la pièce centrale : c'est lui qui matérialise « ça évolue avec moi » et qui permet de revenir en arrière.

---

## 9. Détection des signaux

**Principe directeur : le calcul est déterministe, l'IA interprète.** Les signaux sont calculés en SQL, pas déduits par le modèle. Cela évite les hallucinations sur les chiffres, réduit le coût, et rend le comportement reproductible.

Signaux calculés :

- **Stagnation** — même charge sur un exercice donné pendant 3 séances consécutives
- **Déficit protéines** — cible manquée au moins 3 jours sur les 7 derniers
- **Assiduité** — séances réalisées / prévues sur 14 jours glissants
- **Tendance pondérale** — pente de la moyenne glissante 7 jours sur 3 semaines
- **Tour de taille** — delta sur 4 semaines

L'IA reçoit ces signaux déjà calculés, accompagnés d'un résumé de l'historique. Elle ne reçoit jamais la base brute.

---

## 10. Garde-fous

Règles codées en dur, non négociables par l'IA :

- Aucune proposition ne peut descendre sous un plancher de protéines ou d'apport énergétique
- Le programme ne peut pas changer plus d'une fois toutes les deux semaines
- Les propositions portent sur la **charge**, le **volume** et les **blocages ponctuels** — jamais sur une refonte du choix des exercices pendant les premiers mois
- Toute mention de douleur ou de blessure dans le chat déclenche une réponse qui renvoie vers un professionnel de santé, sans tentative de diagnostic
- L'app ne donne aucun conseil médical ni pharmacologique

---

## 11. Parcours principaux

**En séance.** L'app ouvre sur la séance du jour. Chaque exercice affiche la charge de la dernière fois. Brayan saisit charge et reps, série par série. Un bouton par exercice ouvre le chat avec le contexte déjà chargé (« la presse est prise, donne-moi autre chose »).

**Protéines.** Trois à quatre boutons correspondant à ses repas récurrents, chacun associé à une valeur fixe. Pour un repas ponctuel, saisie libre : l'IA estime une fourchette et enregistre la borne basse. Un bouton « écart » marque la journée sans chercher à estimer précisément.

**Mensurations.** Saisie hebdomadaire, le même jour. Poids et tour de taille obligatoires, le reste optionnel.

**Bilan hebdomadaire.** Chiffres de la semaine, puis les propositions, chacune avec son raisonnement et trois actions : accepter, refuser, en discuter. « En discuter » ouvre le chat sur cette proposition, contexte chargé.

---

## 12. Choix laissés au builder, et mes arbitrages

Arbitrages que je tranche ici pour que l'implémentation ne reste pas bloquée :

- **Authentification** : Supabase Auth par adresse mail et mot de passe, rangé dans le gestionnaire de mots de passe de Brayan ; un lien magique par e-mail reste disponible en secours. Compte unique, pas d'inscription ouverte. *Révisé le 29 novembre 2026 : le lien magique seul ne convient pas. Ouvert depuis Mail, il connecte Safari et non l'app ajoutée à l'écran d'accueil, et le service d'e-mail gratuit de Supabase ne permet pas d'envoyer un code à la place.*
- **Fuseau et semaine** : Europe/Paris, semaine du lundi au dimanche.
- **Unités** : kilogrammes et centimètres.
- **Déclenchement du bilan** : à l'ouverture par Brayan. Une relance par mail via une fonction planifiée est une amélioration ultérieure, pas une exigence de la v1.
- **Données de départ** : le programme 4 jours existant (lundi bas / mardi haut poussée / mercredi bas / jeudi haut tirage) doit être injecté comme version 1, ainsi que le catalogue d'exercices correspondant.
- **Séance hors programme** : autorisée, rattachée à aucun jour de programme, exclue du calcul d'assiduité.
- **Modèles** : un modèle rapide de la gamme Haiku pour le conversationnel, un modèle de la gamme Sonnet ou supérieure pour le bilan. À confirmer au moment de l'implémentation, les références évoluent.

Laissé entièrement au builder : bibliothèque de composants UI, organisation des dossiers, formulation exacte des prompts système, stratégie de tests.

---

## 13. Séquencement suggéré

1. **Socle** — projet Vite, Supabase, auth, schéma, injection du programme
2. **Mode séance** — consultation du jour, saisie des séries, historique des charges
3. **Protéines et mensurations** — saisies rapides, graphiques de tendance
4. **Relais IA** — fonction serverless, routage des modèles, chat contextuel
5. **Moteur de signaux** — requêtes de détection, génération et validation des propositions, versionnement du programme

Les trois premiers lots donnent une app déjà utilisable. Les deux derniers apportent la valeur qui distingue le projet.
