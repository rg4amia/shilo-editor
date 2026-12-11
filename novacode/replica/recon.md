# Carte de reconnaissance : panneau Codex (VS Code, desktop)

Périmètre : le panneau de chat latéral (accueil, liste des conversations, composer). Pas le mode cloud, pas l'abonnement.
Pour : NovaCode (`extensions/novacode-ai`), assistant Azure OpenAI de l'utilisateur.
Date : 2026-12-09

Méthode « salle blanche » : seule la capture fournie par l'utilisateur et le comportement visible ont été étudiés. Aucun code, bundle ni appel réseau de Codex n'a été lu ou copié.

## Sources

| # | source | URL / emplacement | notes |
| --- | --- | --- | --- |
| 1 | Capture de référence Codex | `screens/reference-codex.png` | État accueil, aucune conversation ouverte |
| 2 | Capture NovaCode avant | `screens/novacode-avant.png` | État « nouvelle conversation » |
| 3 | Code NovaCode | `extensions/novacode-ai/src/` | Lu en entier pour l'audit (`docs/rea/REA_AUDIT.md`) |

## Constat structurant

Les onglets « Conversation · Test · Claude Code · Codex » en haut de la capture **ne font pas partie de Codex** : ils forment la barre des conteneurs de vues de la barre latérale secondaire de VS Code, où chaque extension apporte son onglet. NovaCode y a déjà le sien (`viewsContainers.secondarySidebar`). Il ne faut donc pas recréer ces onglets dans le webview : l'extensibilité multi-agents est fournie nativement par VS Code.

## Boucle centrale

Ouvrir le panneau, reprendre une conversation récente ou en écrire une nouvelle, puis laisser l'agent travailler sur le workspace local avec un niveau d'accès et d'effort choisi.

## Écrans

| ID | écran | accès | rôle | composants clés | états vus |
| --- | --- | --- | --- | --- | --- |
| S01 | Accueil | ouverture du panneau, bouton « nouveau » | reprendre ou démarrer | en-tête « Chats » + 3 icônes, liste des récents (titre, âge relatif), « Afficher tout (N) », logo centré en filigrane, bandeau d'environnement, composer | rempli (3 récents) ; vide et chargement non vus |
| S02 | Historique complet | icône horloge, « Afficher tout » | retrouver une conversation | liste, recherche (supposée) | non vu, inféré |
| S03 | Conversation | envoi d'un message, clic sur un récent | travailler avec l'agent | transcript, opérations d'outils, composer | non vu sur la capture |
| S04 | Réglages | icône roue dentée | configurer | non vu | non vu |

## Flux

```
F01 Reprendre une conversation récente
    S01 -> clic sur le titre -> S03
    clics : 1
    cas limites : conversation supprimée entre-temps, génération en cours dans une autre

F02 Démarrer une tâche
    S01 -> saisie -> Entrée -> S03
    clics : 0 (focus déjà dans le composer)
    cas limites : aucune configuration fournisseur, hors ligne, aucun dossier ouvert

F03 Retrouver une ancienne conversation
    S01 -> « Afficher tout (N) » ou icône horloge -> S02 -> recherche -> clic -> S03
    clics : 2 + saisie

F04 Changer l'accès ou l'effort avant d'envoyer
    S01/S03 -> clic « Accès complet » -> choix ; clic « <modèle> <effort> » -> choix
    clics : 2 par réglage
```

## Composants

| composant | variantes | états | utilisé sur |
| --- | --- | --- | --- |
| Icône de barre d'outils | historique, réglages, nouveau | défaut, survol, focus | S01 |
| Ligne de conversation | normale | défaut, survol, active | S01, S02 |
| Lien discret « Afficher tout (N) » | — | défaut, survol | S01 |
| Filigrane logo | — | — | S01 vide |
| Bandeau d'environnement « Travailler en local » | local | info | S01, S03 |
| Composer | — | vide, saisie, désactivé, en cours | S01, S03 |
| Sélecteur d'accès | texte coloré (accès complet en ambre) | fermé, ouvert | composer |
| Sélecteur modèle + effort | texte « modèle effort » | fermé, ouvert | composer |
| Bouton envoyer rond | — | désactivé (vide), actif, arrêt | composer |
| Bouton « + » | pièces jointes | défaut | composer |

## Modèle de données inféré

```
Conversation  id, titre, mise à jour (date), épinglée?, archivée?
              preuve : S01 (titre + âge relatif), « Afficher tout (50) »
              confiance : haute pour titre/date, supposition pour épinglage/archivage

Réglages      niveau d'accès, modèle, effort
              preuve : composer S01
              confiance : haute
```

Relations : Workspace 1-n Conversation. NovaCode a déjà ce modèle (`StoredSession` dans `workspaceState`).

## Matrice de fonctionnalités

Voir `features.csv`. Must : 12, should : 7, could : 4, skip : 3.

## Hors périmètre

- Mode cloud / « Obtenir Plus » : lié à l'offre et à l'infrastructure d'OpenAI.
- Micro / dictée : aucune brique de reconnaissance vocale dans NovaCode ; ne pas afficher un bouton factice.
- Identité visuelle Codex (logo, couleurs) : NovaCode garde son logo et ses couleurs.

## Taille

Écrans 4, flux 4, entités 2. Difficultés : (1) rester natif dans un webview, (2) synchroniser les actions de barre de titre VS Code avec l'état du webview, (3) ne pas casser les fonctions avancées existantes (plan, reprise, compactage). Taille : S-M, car le backend existe déjà.
