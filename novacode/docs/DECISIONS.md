# NovaCode — Décisions d'architecture

Les statuts décrivent les décisions de produit déjà choisies et les validations techniques/juridiques qui restent à faire. Une décision « acceptée » ne signifie pas que son implémentation a été vérifiée.

## ADR-001 — Utiliser Code-OSS comme socle

- **Statut :** Acceptée comme direction produit ; validation technique et juridique à réaliser.
- **Contexte :** Deux propositions existaient : construire un éditeur autonome ou partir d'un fork de Code-OSS.
- **Options :** Éditeur autonome ; fork Code-OSS.
- **Décision :** Le produit part d'un fork Code-OSS, réutilise ses capacités et minimise les modifications du cœur.
- **Conséquences :** La version amont, les licences, la marque, le build et la stratégie de synchronisation doivent être vérifiés avant le développement. Ne pas bâtir un workbench parallèle.

## ADR-002 — Azure OpenAI par variables d'environnement

- **Statut :** Acceptée comme contrat de configuration initial.
- **Contexte :** Le produit doit fonctionner avec un déploiement Azure OpenAI fourni par l'utilisateur.
- **Options :** Variables d'environnement ; configuration UI et SecretStorage ; fournisseur simulé.
- **Décision :** Le parcours initial lit `AZURE_OPENAI_API_KEY`, `AZURE_OPENAI_URL`, `AZURE_OPENAI_API_VERSION` et `AZURE_OPENAI_DEPLOYMENT` depuis l'environnement du processus fournisseur. Aucun mode simulé ne remplace silencieusement une configuration invalide.
- **Conséquences :** La propagation de ces variables au processus concerné doit être vérifiée pour chaque mode de lancement. Les valeurs sont validées ; la clé ne peut pas apparaître dans les logs, l'interface ou Git. Une alternative SecretStorage pourra être étudiée séparément.

## Décisions à documenter avant une distribution

- Version amont et stratégie de synchronisation du fork.
- Branding, marques, notices, télémétrie et services réseau.
- Galerie d'extensions et compatibilité.
- Version Azure API, authentification et modèles/déploiements supportés.
- Chargement des skills/rules et précédence des instructions.
- Intégration REA, si retenue.
- Packaging, signature et mise à jour.

Pour chaque nouvelle décision, ajouter contexte, options, décision, conséquences, statut et date.

