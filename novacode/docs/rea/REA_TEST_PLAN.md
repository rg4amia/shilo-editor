# REA — Plan de tests

## Automatisés (`node --experimental-strip-types --test src/test/*.test.ts`, depuis `extensions/novacode-ai`)

| Domaine | Test |
| --- | --- |
| Âge relatif | bornes minute / heure / jour / semaine / mois / an |
| Épinglage | une conversation épinglée n'est jamais évincée par les plus récentes ; l'épingle survit à une nouvelle sauvegarde |
| Liste | épinglées d'abord, courante marquée, âge calculé |
| Recherche | titre et contenu, insensible à la casse, requête vide = tout |
| Webview | CSP, nonce, aucun gestionnaire inline ni `innerHTML` (tests existants) |
| Permissions, effort, Azure | tests existants (`agentTools`, `azureClient`, `chatOptions`) |

Typage : `../../node_modules/.bin/tsc -p . --noEmit`.

## Manuels (Code-OSS lancé avec `novacode/scripts/dev.sh`)

| # | Parcours | Attendu |
| --- | --- | --- |
| M1 | Ouvrir le panneau | Icônes Historique, Configuration, Nouveau dans la barre de titre ; plus d'onglets internes |
| M2 | Accueil avec plus de 3 conversations | 3 lignes + « Afficher tout (N) » ; clic sur une ligne = reprise |
| M3 | Historique : rechercher un mot présent seulement dans une réponse | La conversation apparaît |
| M4 | Épingler puis créer 30 conversations | L'épinglée reste en tête et n'est pas supprimée |
| M5 | Mode Plan, demander une modification | Aucun outil d'écriture proposé au modèle ; aucun fichier modifié |
| M6 | Mode Demander | Modale de confirmation avec « Voir le diff » |
| M7 | Accès complet | Libellé ambré ; aucune modale |
| M8 | Effort Élevé sur un déploiement de raisonnement | Requête avec `reasoning_effort: "high"` (journal ou proxy) |
| M9 | Workspace multi-root | Bandeau « <dossier> (1er de N) » |
| M10 | Aucun dossier ouvert | Bandeau « Aucun dossier ouvert » |
| M11 | Thème clair, sombre, contraste élevé | Contrastes lisibles, focus visible |
| M12 | Couper le réseau pendant une génération | Bannière, puis « Reprendre » conserve le travail fait |
| M13 | Nouvelle conversation pendant une génération | Génération annulée, accueil affiché |

## Comparaison visuelle

Capturer l'accueil après le lot 2 dans la même largeur que `novacode/replica/screens/reference-codex.png`, puis comparer la disposition (en-tête, liste, filigrane, bandeau, composer) en ignorant les couleurs de marque.
