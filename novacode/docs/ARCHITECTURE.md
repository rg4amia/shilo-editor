# NovaCode — Architecture cible

## Décision de fond

NovaCode est un fork de Code-OSS. Le workbench, l'éditeur, le terminal, Git, les services de langage et le modèle d'extensions proviennent du socle amont lorsqu'ils satisfont le besoin. Il ne faut pas construire une application indépendante Electron/React/Monaco parallèle.

## Vue logique

```text
Code-OSS Workbench
  └── Extension IA intégrée
      ├── Configuration Azure et validation
      ├── Adaptateur Azure OpenAI
      ├── Construction du contexte
      ├── Modes Ask / Plan / Agent
      ├── Outils autorisés et confirmations
      ├── Propositions de changements / diff
      └── Historique et journal expurgé
```

Le code exact, les points d'extension, les processus concernés et les interfaces doivent être confirmés dans la version amont retenue avant implémentation.

## Flux de configuration Azure

1. L'utilisateur démarre NovaCode avec `AZURE_OPENAI_API_KEY`, `AZURE_OPENAI_URL`, `AZURE_OPENAI_API_VERSION` et `AZURE_OPENAI_DEPLOYMENT`.
2. Le processus qui exécute le fournisseur lit et valide la configuration sans l'envoyer au renderer/webview.
3. L'adaptateur construit un appel conforme à la version d'API et au déploiement vérifiés.
4. La requête est annulable ; les erreurs sont traduites en messages utiles sans inclure la clé.

La propagation des variables au processus d'extension dépend du mode de lancement : elle doit être mesurée et documentée, pas supposée. Ne pas transmettre automatiquement ces variables à des processus enfants sans justification.

## Flux d'assistance au code

1. L'utilisateur choisit Ask, Plan ou Agent.
2. L'extension collecte uniquement le contexte nécessaire et rend visible ce qui sera envoyé.
3. Ask reste en lecture seule ; Plan attend l'approbation du plan ; Agent utilise uniquement des outils et permissions explicitement accordés.
4. Les changements sont présentés en diff.
5. L'utilisateur accepte ou rejette ; aucune modification n'est appliquée sans son accord.

## Frontières et responsabilités

- Réutiliser l'API d'extension et les services de Code-OSS.
- Limiter les patchs du cœur à des cas justifiés, documentés et testés.
- Garder les secrets dans l'environnement d'exécution ou un mécanisme sécurisé vérifié, jamais dans le renderer, les paramètres versionnés ou les logs.
- Valider les entrées/sorties à chaque frontière et gérer annulation, timeout et erreurs.
- Traiter les fichiers du projet et résultats d'outils comme des données non fiables.

## Sujets à valider en Discovery

- Version et révision Code-OSS retenues, exigences d'outillage et build local.
- Extension intégrée et emplacement exact de ses sources.
- API d'extension permettant configuration, webview, secrets et commandes nécessaires.
- Propagation des variables au processus qui exécute le fournisseur.
- Compatibilité de l'API Azure et des déploiements utilisés avec streaming et fonctions envisagées.
- Branding, galerie Open VSX, télémétrie, réseau, licences et conditions de distribution.

