# REA — Plan d'implémentation

| Lot | Contenu | État |
| --- | --- | --- |
| 1 Fondations | Audit, carte de reconnaissance (`novacode/replica/`), architecture, spécification UI | fait (2026-12-09) |
| 2 Interface principale | Actions natives de la barre de titre, suppression des onglets internes, accueil avec récents, historique avec recherche et épinglage, âge relatif | fait (2026-12-09) |
| 3 Composer | Bandeau « Travailler en local », sélecteurs discrets, niveau d'accès coloré, envoi désactivé si vide, note raccourcie | fait (2026-12-09) |
| 4 Moteur | Extraire `ConversationEngine` de `chatView.ts` ; choix du dossier en multi-root | à faire |
| 5 Fournisseur | Effort « très élevé » (`xhigh`) une fois vérifié sur le déploiement Azure réel, avec repli si le déploiement le refuse | à faire |
| 6 Historique avancé | Archivage, renommage | à faire |

## Fichiers modifiés par les lots 2 et 3

- `extensions/novacode-ai/package.json`, `package.nls.json` : 3 commandes + menus `view/title`.
- `extensions/novacode-ai/src/extension.ts` : enregistrement des commandes.
- `extensions/novacode-ai/src/chat/sessions.ts` : épinglage, âge relatif, résumés pour la liste, recherche.
- `extensions/novacode-ai/src/chat/chatView.ts` : protocole (`show`, `reset`, `sessions`, `workspace`, `pinSession`), file d'attente avant `ready`.
- `extensions/novacode-ai/src/chat/chatHtml.ts` : accueil, historique, composer.
- `extensions/novacode-ai/src/test/sessions.test.ts` : tests des nouvelles fonctions.

## Non-régression

Toutes les commandes `/`, la reprise réseau, le plan, les pièces jointes et les modes restent branchés sur les mêmes messages ; seule leur présentation change. `/history` et `/config` ouvrent les vues correspondantes comme avant.
