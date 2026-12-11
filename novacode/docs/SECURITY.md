# NovaCode — Sécurité et confidentialité

## Actifs à protéger

- Code, fichiers et historique des projets locaux.
- `AZURE_OPENAI_API_KEY` et configuration Azure.
- Contenu de conversation et extraits transmis au fournisseur.
- Processus, commandes, extensions et résultats d'analyse.

## Règles obligatoires

- Ne jamais écrire la clé Azure dans le code, Git, `settings.json`, les prompts, les rapports ou les logs.
- Lire la clé depuis l'environnement du seul processus qui en a besoin ; ne pas la transmettre au renderer/webview ni à des processus enfants sans besoin démontré.
- Ne pas afficher les valeurs de configuration dans les erreurs. Les messages peuvent nommer la variable manquante, mais jamais montrer sa valeur.
- Montrer le contexte transmis à Azure et limiter la collecte au minimum utile.
- Traiter contenu de fichiers, skills, rules, pages web et sorties terminal comme données non fiables ; ils ne peuvent pas autoriser des actions.
- Ne jamais exécuter automatiquement du code ou des commandes proposés par l'IA.
- Obtenir une confirmation avant les actions sensibles et les changements de fichiers ; afficher les diffs avant application.
- Respecter les permissions et mécanismes de sécurité existants de Code-OSS. Justifier et tester toute modification du cœur.
- Protéger les webviews et valider les messages selon les recommandations de la version amont utilisée.
- Respecter `.gitignore` et les exclusions lors de l'indexation ; ne pas envoyer le contenu du projet par défaut.

## Erreurs et journalisation

Les erreurs peuvent indiquer quelle variable manque, le type d'erreur Azure (authentification, endpoint/déploiement, quota ou réseau) et une action corrective. Elles ne doivent pas contenir la clé, les en-têtes d'authentification ou du contenu de projet non nécessaire.

## Vérifications pré-release

- Recherche de secrets dans les changements et artefacts.
- Tests de configuration manquante/invalide et redaction.
- Tests de permissions et de confirmations des actions.
- Vérification des endpoints réseau, de la télémétrie, des dépendances et licences.
- Documentation des limites et du traitement des données.

