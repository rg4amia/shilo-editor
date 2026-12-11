# NovaCode — Roadmap initiale

Cette roadmap est une proposition. Les jalons techniques doivent être recalibrés après accès au dépôt Code-OSS et validation de la phase Discovery.

## Phase 0 — Discovery (à faire avant le code)

- [ ] Confirmer dépôt, version amont et état local.
- [ ] Vérifier documentation build, outils et prérequis.
- [ ] Examiner licences, marques, télémétrie, réseau et galerie.
- [ ] Déterminer le mécanisme d'extension intégrée et les points d'intégration.
- [ ] Vérifier le contrat Azure et le passage des variables au processus fournisseur.
- [ ] Finaliser ADR, modèle de menace et backlog ; obtenir validation.

**Gate :** architecture, contraintes et plan d'implémentation validés.

## Phase 1 — Fork et lancement

- [ ] Build de développement reproductible.
- [ ] Branding minimal conforme aux validations.
- [ ] Procédure de synchronisation amont documentée.

**Gate :** l'éditeur démarre localement et le build est documenté.

## Phase 2 — Connexion Azure réelle

- [ ] Lire et valider les quatre variables d'environnement.
- [ ] Documenter le lancement et vérifier la propagation au processus fournisseur.
- [ ] Implémenter l'adaptateur selon la version d'API et le déploiement validés.
- [ ] Gérer streaming, annulation et erreurs sans divulguer la clé.
- [ ] Ajouter des tests mockés et vérifier un appel réel dans un environnement autorisé.

**Gate :** le parcours accepté dans `PRD.md` fonctionne, sans fallback silencieux.

## Phase 3 — Chat et contexte

- [ ] Modes Ask et Plan.
- [ ] Contexte minimal, contrôlable et visible.
- [ ] Journal expurgé et états d'erreur/chargement/annulation.

## Phase 4 — Agent contrôlé

- [ ] Outils limités et permissions explicites.
- [ ] Proposition de diff avec acceptation/rejet.
- [ ] Confirmation avant commande ou test.

## Phase 5 — Capacités additionnelles

- [ ] Skills, rules et workflows.
- [ ] Complétion inline ou index local selon faisabilité et besoin validés.
- [ ] REA Lab facultatif après vérification de ses capacités et licences.

## Phase 6 — Préparation de distribution

- [ ] Tests sur plateformes ciblées.
- [ ] Vérification sécurité, licences, réseau et secrets.
- [ ] Packaging, signature et mise à jour selon les mécanismes validés.

