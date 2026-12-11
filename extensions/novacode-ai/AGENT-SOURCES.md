# Sources d'agents reconnues par Shilo

Shilo lit les conventions de plusieurs agents. Un seul registre les décrit :
`src/chat/agentSources.ts`. Ce fichier est la référence ; ne duplique pas ces listes ailleurs.

## Instructions du projet (prompt système)

| Écosystème | Fichiers |
| --- | --- |
| Shilo / harness | `AGENTS.md`, `SHILO.md`, `NOVACODE.md` |
| Claude Code | `CLAUDE.md`, `.claude/CLAUDE.md` |
| Cline | `.clinerules` (fichier) |

## Dossiers de règles

Tous les `*.md` de ces dossiers sont lus, dans l'ordre des noms :

- `.shilo/rules/` (Shilo)
- `.clinerules/` (Cline)
- `.claude/rules/` (Claude Code)

## Instructions de sous-dossier

Dans un sous-dossier, le premier fichier présent parmi `AGENTS.md`, `CLAUDE.md`,
`SHILO.md`, `NOVACODE.md` est ajouté au résultat du premier outil qui touche ce dossier.

## Commandes et sous-agents

| Écosystème | Dossiers |
| --- | --- |
| Shilo | commandes `.shilo/commands/`, sous-agents `.shilo/agents/` |
| Claude Code | commandes `.claude/commands/`, sous-agents `.claude/agents/` |
| opencode | commandes `.opencode/commands/` et `.opencode/command/`, sous-agents `.opencode/agents/` et `.opencode/agent/` |

Les mêmes dossiers sont aussi lus dans le dossier personnel de l'utilisateur.

## Limites

- Instructions du projet : 12 000 caractères au total, un seul budget.
- Fichier d'instruction : 200 Ko maximum, sinon ignoré.
- Règles : 50 fichiers maximum, tous dossiers confondus.
- Sous-dossier : 8 000 caractères par fichier.
