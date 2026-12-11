# REA — Architecture cible

## Principe

Faire évoluer NovaCode par extraction progressive, pas par réécriture. Chaque responsabilité de la cible correspond à un module existant ou à un découpage de `chatView.ts` ; la logique pure reste hors de `vscode` pour rester testable avec `node:test`.

## Couches

```
VS Code (natif)        Barre latérale secondaire, onglets de conteneurs, barre de titre de vue, modales, diff
        │ commandes / view/title
Présentation (webview) chatHtml.ts : Accueil · Conversation · Historique · Réglages · Composer
        │ postMessage (validé côté extension)
Application            chatView.ts (protocole) → ConversationEngine, SessionStore, WorkspaceContext
Agent                  toolDefs.ts / agentTools.ts : outils, permissions, approbation, annulation
Fournisseur            azureClient.ts / azureConfig.ts : streaming, retries, reasoning_effort
Infrastructure         workspaceState, système de fichiers, index, outils externes
```

## Correspondance avec la cible demandée

| Cible du brief | Réalisation NovaCode |
| --- | --- |
| WorkspaceTabs | **Natif** : conteneur `viewsContainers.secondarySidebar`. Chaque agent (Claude Code, Codex, NovaCode…) a déjà son onglet ; ne pas le recréer dans le webview. |
| ChatHeader | Actions `view/title` (nouveau, historique, réglages) en codicons natives |
| ConversationList / Sidebar | Accueil (3 récents) + vue Historique (recherche, épingle, suppression) dans le webview |
| MessageList / MessageBubble | `render()`, `toolCard()`, `addUser()` existants |
| MessageComposer, AttachmentManager | Composer existant, restylé ; `attachments.ts` |
| PermissionSelector | `<select id=mode>` → `setMode` → `toolsForMode` / `requiresApproval` |
| ReasoningSelector | `<select id=effort>` → `reasoning_effort` |
| EmptyState / LoadingState | Accueil avec filigrane ; point animé `.live` existant |
| ConversationService, HistoryService | `sessions.ts` (pur) + `NovaChatViewProvider` |
| AgentService, PermissionService | `agentTools.ts`, `toolDefs.ts` |
| WorkspaceContextService | `root()` + bandeau « Travailler en local » (nom du dossier réellement utilisé) |
| AzureOpenAIProvider | `azureClient.ts` (inchangé) |
| ConversationRepository | `workspaceState` via `sessions.ts` |

## Protocole webview ajouté

Extension → webview :
- `{ type: 'show', view: 'chat' | 'history' | 'config' }` : déclenché par les actions de la barre de titre.
- `{ type: 'reset' }` : nouvelle conversation demandée depuis la barre de titre.
- `{ type: 'sessions', items, total, query }` : `items` = `{ id, title, age, pinned, current }`, âge calculé côté extension.
- `{ type: 'workspace', name, folders }` : dossier sur lequel l'agent travaille.

Webview → extension :
- `{ type: 'listSessions', text?: query }` (recherche titre + contenu), `{ type: 'pinSession', text: id, value: boolean }`.

Les messages qui arrivent avant que le script du webview soit prêt sont mis en attente et envoyés sur `ready`.

## Étapes suivantes (non faites dans ce lot)

1. Extraire de `chatView.ts` une classe `ConversationEngine` (boucle `runTurn`, compactage, reprise) qui ne connaît pas le webview, pour accueillir d'autres agents.
2. Multi-root : laisser choisir le dossier de travail, puis le passer à `AgentToolRunner`.
3. Archivage des conversations (drapeau `archived`, filtre dans l'historique).
