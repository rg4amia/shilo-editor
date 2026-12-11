# REA — Spécification UI/UX

Références : `novacode/replica/screens/reference-codex.png` (cible) et `novacode-avant.png` (avant). On reprend la hiérarchie et les comportements, pas l'identité : logo, couleur d'accent et libellés restent ceux de NovaCode.

## Règles

- Couleurs uniquement via les variables de thème `--vscode-*` (thèmes clair, sombre, contraste élevé). Seule exception : l'accent de marque NovaCode `--nova-accent`.
- Pas de cartes décoratives, de dégradés ni d'animations autres que le point de génération existant.
- Typographie : police et taille de l'éditeur ; titres de section en `descriptionForeground`.
- Toute action est accessible au clavier, avec un `aria-label` et un focus visible (`--vscode-focusBorder`).

## En-tête (natif)

Barre de titre de la vue, de gauche à droite : `$(history)` Historique, `$(settings-gear)` Configuration, `$(add)` Nouvelle conversation. Les onglets internes du webview sont supprimés.

## Accueil (conversation vide)

1. Section « Conversations » (libellé discret, 0,85 em) : jusqu'à 3 lignes, épinglées d'abord, puis les plus récentes. Ligne : titre tronqué avec points de suspension à gauche, âge relatif à droite (`maintenant`, `12 min`, `23 h`, `2 j`, `1 sem.`, `3 mois`, `1 an`). Survol : fond `list-hoverBackground`.
2. « Afficher tout (N) » en texte discret si N > 3 : ouvre l'Historique.
3. Filigrane : logo NovaCode 44 px centré dans l'espace restant, opacité 0,25, `aria-hidden`.
4. Aucune conversation : pas de section, filigrane seul.

## Historique

Ligne d'en-tête : bouton retour `←`, titre « Conversations », puis champ de recherche (titre et contenu, 150 ms d'attente). Liste complète avec les mêmes lignes que l'accueil, et deux actions visibles au survol ou au focus : épingler/désépingler et supprimer. Conversation courante en gras.

## Composer

```
┌ ▭ Travailler en local · <dossier> ─────────────┐  bandeau (onglet collé au composer)
┌───────────────────────────────────────────────────┐
│ Que voulez-vous faire ?                           │
│ [chips pièces jointes]                            │
│ +  [fichier actif ✕]  Accès complet     ~3k  modèle  Moyen  (↑) │
└───────────────────────────────────────────────────┘
 Envoyé à Azure : …                                   note d'une ligne
```

- Bandeau : icône d'ordinateur, « Travailler en local », nom du dossier en discret. Infobulle : ce que l'agent peut lire et modifier. Sans dossier ouvert : « Aucun dossier ouvert ». En multi-root : nom du premier dossier + « (1er de N) », car c'est le seul utilisé.
- Sélecteurs sans bordure ni chevron, fond au survol. Niveau d'accès coloré : Accès complet en `editorWarning-foreground`, Plan en `textLink-foreground`. La bordure du composer reste neutre (elle passe en `focusBorder` au focus).
- Effort : Auto, Minimal, Faible, Moyen, Élevé (libellés courts ; l'infobulle précise « effort de raisonnement »).
- Bouton envoyer rond, désactivé tant que le champ est vide ; remplacé par ■ pendant la génération.
- `+` ouvre le sélecteur de fichiers ; son infobulle rappelle le glisser-déposer (Maj) et le collage de captures.

## États

| État | Rendu |
| --- | --- |
| Vide | Accueil |
| Génération | point animé, bouton ■, Échap annule |
| Erreur réseau | bannière + « Reprendre » (existant) |
| Configuration Azure invalide | message d'erreur dans le fil + vue Configuration |
| Aucun dossier | bandeau « Aucun dossier ouvert » ; les outils de fichiers refusent |
