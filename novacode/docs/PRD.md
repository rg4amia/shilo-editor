# NovaCode — Product Requirements Document

## Vision

NovaCode est un éditeur de développement assisté par IA, construit à partir d'un fork maintenable de Code-OSS. Il permet aux développeurs d'utiliser leur propre déploiement Azure OpenAI tout en gardant la maîtrise du contexte transmis et des actions effectuées.

## Utilisateurs

- Développeurs individuels qui souhaitent travailler avec leur propre ressource Azure OpenAI.
- Équipes de développement qui ont besoin d'un assistant intégré et d'un contrôle explicite des changements.

## Objectifs

- Construire et lancer le fork selon les procédures officielles vérifiées de Code-OSS.
- Fournir une extension IA intégrée, plutôt que réécrire le workbench ou l'éditeur.
- Se connecter réellement à Azure OpenAI avec la configuration d'environnement définie ci-dessous.
- Proposer le contexte et les changements à l'utilisateur, qui garde le contrôle.
- Éviter les fuites de secrets et l'exécution non autorisée.

## Configuration Azure requise

Le parcours initial doit pouvoir fonctionner avec les quatre variables suivantes dans l'environnement du processus qui exécute le fournisseur :

| Variable | Rôle |
|---|---|
| `AZURE_OPENAI_API_KEY` | Clé secrète du service Azure OpenAI |
| `AZURE_OPENAI_URL` | URL HTTPS de la ressource |
| `AZURE_OPENAI_API_VERSION` | Version d'API explicitement choisie |
| `AZURE_OPENAI_DEPLOYMENT` | Nom exact du déploiement Azure |

Les valeurs manquantes ou invalides doivent produire une erreur explicite qui nomme la variable, sans révéler sa valeur. Aucun basculement silencieux vers un fournisseur ou un mode simulé n'est permis. Ne pas exiger que la clé soit saisie dans l'interface ou enregistrée dans `settings.json`.

## Périmètre initial

### Requis

- Fork Code-OSS reproductible et instructions de build vérifiées.
- Extension IA intégrée avec configuration Azure, erreurs compréhensibles, streaming et annulation.
- Mode Ask en lecture seule.
- Modes Plan et Agent avec confirmation des étapes et permissions appropriées.
- Contexte minimal et visible avant envoi au fournisseur.
- Modifications proposées sous forme de diff, jamais appliquées sans acceptation humaine.
- Tests ciblés, journalisation expurgée et documentation de développement.

### Après validation du socle

- Complétion inline selon les capacités mesurées du déploiement.
- Skills, rules et workflows avec chargement progressif.
- Indexation locale facultative, respectant `.gitignore` et les exclusions.
- Module REA facultatif, si ses APIs, licences et capacités sont vérifiées.
- Packaging, signature et processus de mise à jour selon les besoins validés.

## Hors périmètre initial

- Réécriture du workbench, de l'éditeur ou de l'Extension Host de Code-OSS.
- Compatibilité garantie avec toutes les extensions VS Code.
- Exécution automatique de commandes, scripts ou actions proposées par l'IA.
- Envoi du contenu du projet par défaut.
- Fonctionnalités simulées présentées comme opérationnelles.

## Critères d'acceptation du premier parcours Azure

- Le fournisseur lit les quatre variables requises dans le processus attendu.
- Le mode de lancement et la propagation de l'environnement sont documentés et testés.
- Un appel réel au déploiement configuré fonctionne dans un environnement autorisé.
- Une configuration manquante ou erronée affiche une erreur utile sans divulguer de secret.
- La clé n'apparaît ni dans les logs, ni dans l'interface/webview, ni dans les fichiers suivis par Git.
- Les erreurs réseau, authentification, déploiement et quota sont traitées explicitement.
- Les tests automatisés utilisent des réponses mockées et n'appellent pas Azure sans autorisation.

