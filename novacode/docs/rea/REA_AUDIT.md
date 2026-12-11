# REA — Audit de l'existant NovaCode

Date : 2026-12-09 · Périmètre : `extensions/novacode-ai` (≈ 3 000 lignes TypeScript, 52 tests `node:test`). Toutes les affirmations ci-dessous viennent de la lecture du code ; les références sont relatives à `extensions/novacode-ai/`.

## 1. Cartographie

| Module | Rôle | Dépend de `vscode` |
| --- | --- | --- |
| `src/extension.ts` | Activation, commandes, enregistrement du webview, installation des outils (rtk, graphify, headroom) | oui |
| `src/chat/chatView.ts` | `NovaChatViewProvider` : protocole webview, boucle d'agent, sessions, pièces jointes, mentions, compactage, reprise réseau | oui |
| `src/chat/chatHtml.ts` | HTML/CSS/JS du webview en chaînes ; CSP stricte avec nonce, aucun `innerHTML` | non |
| `src/chat/sessions.ts` | Stockage des conversations (`StoredSession`), titre, élagage, transcript | non |
| `src/chat/memory.ts` | Budget de contexte, compactage, recherche dans les conversations, mémoire projet | non |
| `src/chat/chatOptions.ts` | Commandes `/`, mentions `@`, niveaux d'effort, fichiers d'instructions | non |
| `src/chat/attachments.ts`, `contextBuilder.ts` | Pièces jointes, captures, contexte du fichier actif, filtrage des fichiers sensibles | non |
| `src/agent/toolDefs.ts`, `agentTools.ts` | 14 outils d'agent, modes de permission, approbation modale, diff, annulation de tour | partiel |
| `src/azureClient.ts`, `azureConfig.ts` | Chat Completions Azure en streaming, retries, `reasoning_effort`, validation des 4 variables | non |
| `src/index/*` | Index des fichiers du workspace (recherche pour `@`) | oui |

Les modules « non » sont testés sans VS Code : c'est la bonne frontière pour ajouter de la logique testable.

## 2. Fonctionnalités disponibles (vérifiées dans le code)

- Streaming des réponses (`streamChatEvents`), annulation (bouton ■, Échap), timeout d'inactivité de 90 s.
- Multi-conversations persistantes par workspace (`workspaceState`, 30 max), reprise, suppression.
- Permissions **réellement appliquées** : `plan` retire les outils d'écriture de la requête (`toolsForMode`), `ask` demande une confirmation modale avec diff, `acceptEdits` applique les modifications de fichiers mais demande pour les commandes, `full` ne demande rien (`requiresApproval`, `agentTools.ts` `approve`).
- Effort de raisonnement transmis tel quel en `reasoning_effort` (`default` = paramètre omis).
- Sélection du déploiement (modèle) parmi `AZURE_OPENAI_DEPLOYMENT` + `novacode.deployments`.
- Pièces jointes (texte, Word/PDF/Excel extraits, images), collage et glisser-déposer de captures, validation côté extension.
- Mentions `@chemin` et `@chemin#L10-20`, autocomplétion depuis l'index.
- 18 commandes `/` (dont `/plan`, `/compact`, `/history`, `/review`).
- Plan d'agent (`update_plan`), approbation de plan, limite d'étapes avec « Continuer ».
- Gestion réseau : retries automatiques, bannière hors ligne, « Reprendre » sans perdre le travail fait.
- Annulation des modifications du dernier tour, liste des fichiers modifiés.
- Sécurité : fichiers sensibles refusés (`isSensitivePath`), clé jamais envoyée au webview, chemins contraints au workspace (`resolveInside` + `realpath`).

## 3. Partiellement implémenté

- **Historique** : liste plate dans un onglet ; ni recherche, ni âge relatif, ni épinglage, ni accès depuis l'accueil.
- **Contexte local** : les outils agissent sur `workspaceFolders[0]` uniquement (`root()`), sans que l'interface le dise ; en multi-root, les autres dossiers sont invisibles pour l'agent.
- **Sélecteur de modèle** : masqué s'il n'y a qu'un déploiement (comportement voulu, mais le modèle actif n'est alors visible nulle part).

## 4. Absent

- Actions natives dans la barre de titre de la vue (nouveau, historique, réglages).
- Accueil avec conversations récentes.
- Recherche et épinglage des conversations ; archivage.
- Effort « très élevé » : `reasoning_effort: "xhigh"` n'est accepté que par certains déploiements récents. Non exposé tant qu'il n'est pas vérifié sur le déploiement réel (sinon erreur 400).
- Dictée vocale : aucune brique ; ne pas afficher de bouton factice.

## 5. Composants réutilisables

`sessions.ts` (stockage), `searchSessions` (`memory.ts`), protocole de messages du webview (validé côté extension), `selectTab`, `button()`, `toolCard()`, `render()` (markdown sûr) dans `chatHtml.ts`.

## 6. Problèmes UX/UI

1. Onglets internes « Conversation / Historique / Configuration » : doublonnent la barre d'onglets native de la barre latérale secondaire et prennent une ligne verticale.
2. Accueil vide : une phrase grise en haut, rien pour reprendre un travail récent.
3. Bordure du composer orange en mode Accès complet : signal fort et permanent ; la référence colore seulement le libellé du niveau d'accès.
4. Les sélecteurs ont un style de liste déroulante encadrée, ce qui alourdit la barre du composer.
5. Note de confidentialité sur deux lignes, avec une astuce de glisser-déposer qui irait mieux dans une infobulle.
6. Rien n'indique quel dossier l'agent peut lire et modifier.

## 7. Dette technique

- Interface entière dans des chaînes (`chatHtml.ts`, 800 lignes) : pas de typage ni de lint du script du webview. Acceptable pour l'instant ; à découper si l'interface grossit encore.
- `chatView.ts` (930 lignes) mélange protocole webview et boucle d'agent. Séparation proposée dans `REA_ARCHITECTURE.md`, sans réécriture immédiate.
- Chaînes françaises codées en dur (pas de `vscode.l10n`) : cohérent dans toute l'extension, à traiter globalement si NovaCode est traduit.
- Commentaire JSDoc dupliqué au-dessus de `ask()` (`chatView.ts`).
