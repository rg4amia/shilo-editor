# NovaCode — Suivi du projet

## État actuel

- **Étape :** préparation documentaire, avant la phase Discovery technique.
- **Socle choisi :** fork Code-OSS.
- **Fournisseur IA initial :** Azure OpenAI, configuré par les quatre variables documentées dans `PRD.md`.
- **Dépôt Code-OSS :** cloné (shallow, depth 1) dans `../../vscode-upstream`, version 1.151.0, commit 9093b81, exige Node 24.22.3. Chemin actuel : `~/Documents/PROJET-PERSO/vscode-upstream` (sans espace, voir journal).
- **Implémentation :** démarrée. Extension intégrée `extensions/novacode-ai` : validateur de configuration Azure + commande `NovaCode: Vérifier la configuration Azure OpenAI`. Aucun appel réseau, aucun chat.

## Jalons

| Jalon | État | Condition de clôture |
|---|---|---|
| Documentation et règles initiales | En cours | Documents relus et acceptés |
| Discovery et architecture | À faire | Vérifications techniques, ADR et plan validés |
| Fork et build | À faire | Build local reproductible |
| Connexion Azure réelle | À faire | Critères du PRD vérifiés |
| Chat et contexte | À faire | Tests et parcours validés |
| Agent et diffs | À faire | Actions contrôlées et approbation testée |
| Distribution | À faire | Vérifications pré-release complétées |

## Prochaine action

Localiser le dépôt Code-OSS cible, puis réaliser uniquement la phase Discovery définie dans `MASTER-PROMPT.md`. Ne pas considérer les tâches « À faire » comme implémentées.

## Journal des mises à jour

- 2026-12-07 — Création du cadre initial ; aucun code produit ni test technique exécuté.

- 2026-12-08 Clone amont ; première tranche `novacode-ai` ; 5 tests unitaires du validateur OK (node --experimental-strip-types) ; compilation/typecheck Code-OSS non exécutés (Node 24 et npm install requis).
- 2026-12-08 Installation des dépendances : `npm ci` impossible (pas de package-lock, le dépôt exige **pnpm**, version épinglée 12.16.0). `pnpm install` OK sous Node 24.22.3. Deux pièges locaux : (1) un chemin avec espace (`PROJET PERSO`) casse la compilation de `@vscode/fs-copyfile`, dépôt déplacé vers `PROJET-PERSO` ; (2) `libtool` GNU de MAMP masque celui d'Apple et casse `@vscode/sqlite3` : lancer avec `PATH=/usr/bin:$PATH`. `pnpm run compile` de `novacode-ai` : 0 erreur après ajout de `rewriteRelativeImportExtensions` au tsconfig ; 5 tests OK.
- 2026-12-08 Chargeur de skills (`src/skills/skillLoader.ts`, métadonnées puis contenu à la demande, YAML plié géré) et 12 skills tiers embarqués en texte seul dans `extensions/novacode-ai/skills/` (sources, commits et licences : `THIRD_PARTY_SKILLS.md`). Non embarqués : find-skills, agent-browser, browser-use, ui-ux-pro-max. Chargeur non branché à une commande ni à Azure. 14 tests OK, compilation 0 erreur.
- 2026-12-08 Phase 1 : `pnpm run build-fast` OK (exit 0), `./scripts/code.sh` démarre l'éditeur (Electron téléchargé dans `.build/electron`), extension découverte (`novacode.novacode-ai` dans exthost.log). Commandes non exécutées dans l'UI (non vérifié). Phase 2 : adaptateur `azureClient.ts` (Chat Completions en streaming, annulation par token, timeouts connexion/inactivité, plafond de taille, erreurs sans clé ni message Azure, `redirect: error`) + commande `NovaCode: Tester la connexion Azure OpenAI` (message fixe, aucun contenu projet). 22 tests OK avec `fetch` simulé, compilation 0 erreur. **Aucun appel réel à Azure effectué** : gate Phase 2 non atteint.
- 2026-12-08 Panneau NovaCode (barre latérale secondaire, vue webview `novacode.chatView`, onglets Chat et Configuration) : CSP stricte avec nonce, texte inséré via textContent, messages du webview validés, seuls noms et états des variables transmis au webview. Chat en streaming avec annulation, historique mémoire limité à 20 messages ; contexte envoyé = texte saisi seulement, aucun fichier du projet. 25 tests OK, compilation 0 erreur. **Non vérifié visuellement dans l'éditeur** (rechargement de fenêtre requis).
- 2026-12-08 `novacode/scripts/dev.sh` : lance l'éditeur avec profil dédié (`~/.novacode-dev`), hérite les variables AZURE_OPENAI_* du terminal sans les lire, désactive le chat Copilot natif via le réglage utilisateur `chat.disableAIFeatures` (existe dans `src/vs/platform/chat/common/chatSettings.ts` ; effet visuel non vérifié).
- 2026-12-09 REA panneau (référence : panneau Codex, salle blanche). Documents `docs/rea/REA_*.md`, carte `replica/recon.md` + `features.csv`, captures avant/après dans `replica/screens/`. Implémenté : actions natives de la barre de titre (nouveau, historique, configuration) à la place des onglets internes, accueil avec 3 conversations récentes + « Afficher tout (N) » + filigrane, historique avec recherche (titre et contenu) et épinglage (épinglées jamais évincées), âge relatif, bandeau « Travailler en local · <dossier> », composer allégé (niveau d'accès coloré, bouton envoyer désactivé si vide). 55 tests OK, tsc 0 erreur, oxlint identique à avant (16 problèmes préexistants). Rendu vérifié en Chromium headless avec un faux hôte ; **non vérifié dans Code-OSS lancé** (parcours M1-M13 de `REA_TEST_PLAN.md` à faire).
- 2026-12-09 Limite d'étapes de l'agent supprimée par défaut (`novacode.maxAgentSteps` = 0 : illimité ; une valeur ≥ 5 remet un plafond). Vérifié dans Code-OSS lancé (skill launch, copie du profil `~/.novacode-dev`) : actions natives Historique / Configuration / Nouveau, bandeau « Travailler en local », vue Historique et Configuration OK, aucune erreur NovaCode dans les journaux. Captures : `replica/screens/live/`. Non vérifié : un vrai échange Azure (variables absentes dans le terminal de lancement).
