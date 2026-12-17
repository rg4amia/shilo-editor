# Shilo et Lightroom Classic (local)

Shilo pilote la version locale de Lightroom Classic pour retoucher les photos sélectionnées. Le
lien est **local uniquement** : aucun port ouvert, aucune connexion internet.

## Installation (une fois)

1. Copie le dossier `Shilo.lrplugin` du projet dans un dossier stable, par exemple :
   `~/Library/Application Support/Adobe/Lightroom/Modules/Shilo.lrplugin` (macOS) ou
   `%APPDATA%\Adobe\Lightroom\Modules\Shilo.lrplugin` (Windows).
   Tu peux aussi le laisser dans le projet et l'ajouter avec le gestionnaire de modules complémentaires.
2. Dans Lightroom Classic : **Fichier > Gestionnaire de modules complémentaires > Ajouter**, puis
   choisis `Shilo.lrplugin`. Vérifie que l'état est « Activé ».
3. Le menu **Bibliothèque > Extensions > Shilo : état de la connexion** confirme que le plugin tourne.

Au démarrage, le plugin crée `~/.shilo/lightroom/` avec :

| Élément | Rôle |
| --- | --- |
| `inbox/` | Shilo écrit la demande (`<id>.json`). |
| `outbox/` | Le plugin écrit la réponse (`<id>.json`). |
| `status.json` | Signe de vie réécrit chaque seconde (`time` en secondes). |
| `last-error.txt` | Dernière erreur de la boucle du plugin, si elle existe. |

## Utilisation dans Shilo

Sélectionne une photo dans Lightroom Classic, puis demande par exemple :
« rends cette photo plus lumineuse avec des tons chauds ».

Shilo :

1. appelle l'outil `lightroom` avec `action: "selection"` pour voir la photo et ses réglages ;
2. traduit la demande en réglages Lightroom (exposition, contraste, température…) ;
3. demande ton accord, puis appelle `action: "apply"` avec ces réglages ;
4. Lightroom les applique dans l'historique (annulables avec Cmd+Z / Ctrl+Z).

Un preset existant s'applique avec `action: "presets"` (liste des noms), puis `action: "preset"`.

Pour un dossier du catalogue (sous-dossiers inclus) ou le catalogue entier, Shilo peut aussi appliquer un ensemble de réglages communs ou un preset
à toutes les photos (les vidéos sont exclues), puis lancer un export JPEG en qualité 90 %, sRGB et
pleine résolution. Le dossier est créé sous `~/Pictures/Shilo-Export/<date-heure>` ; les fichiers
existants ne sont pas écrasés. Pour cibler un dossier, Shilo liste d'abord les dossiers (`folders`) puis passe son chemin à `catalog` et `batch`. Shilo demande confirmation avant le traitement global et indique le
nombre de photos concernées. Les réglages sont toujours non destructifs dans Lightroom ; l’export
crée des JPEG distincts.

## Limites

- Lightroom Classic seulement (pas la version cloud).
- Réglages de développement et presets ; pas de retouche générative (suppression d'objet, ciel).
- Le traitement global applique le même preset ou les mêmes réglages à chaque photo. L'analyse
  visuelle individuelle n'est pas disponible : les pixels ne sont pas transmis à Shilo.
- Un seul échange à la fois : une requête ordinaire attend au plus 15 s ; un traitement global peut durer jusqu'à 30 minutes.
