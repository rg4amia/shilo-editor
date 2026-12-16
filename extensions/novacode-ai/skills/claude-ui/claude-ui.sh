#!/bin/bash
# Shilo. Licensed under the MIT License.
# Délègue une tâche UI/UX à Claude Code (CLI `claude`, mode non interactif) dans le dossier courant (racine du projet).
# Brief sur l'entrée standard. Affiche le compte rendu de Claude, les fichiers créés ou modifiés et le coût.
# Variables optionnelles : CLAUDE_UI_MODEL (ex. opus, sonnet ; défaut : modèle par défaut de Claude Code),
# CLAUDE_UI_BUDGET_USD (plafond de dépense, défaut 5), CLAUDE_BIN (chemin du binaire claude).
set -u

claude_bin="${CLAUDE_BIN:-$(command -v claude 2>/dev/null || echo "$HOME/.local/bin/claude")}"
if [ ! -x "$claude_bin" ]; then
	echo "Erreur : Claude Code (commande claude) est introuvable. Installation : https://claude.com/claude-code, puis « claude » une fois pour se connecter."
	exit 2
fi

brief="$(cat)"
if [ -z "${brief//[[:space:]]/}" ]; then
	echo "Erreur : brief vide. Passe le brief sur l'entrée standard (heredoc <<'BRIEF' … BRIEF)."
	exit 2
fi

here="$(cd "$(dirname "$0")" && pwd)"
guidelines="$(cat "$here/design-guidelines.md")"
marker="$(mktemp -t claude-ui)"
output="$(mktemp -t claude-ui-out)"
trap 'rm -f "$marker" "$output"' EXIT
sleep 1 # mtime resolution: files written by Claude must be strictly newer than the marker

model_args=()
if [ -n "${CLAUDE_UI_MODEL:-}" ]; then
	model_args=(--model "$CLAUDE_UI_MODEL")
fi

# Edits only: no shell, no web, no sub-agents. Shilo runs the checks (lint, tests, screenshots) afterwards.
printf '%s' "$brief" | "$claude_bin" -p \
	--output-format json \
	--no-session-persistence \
	--permission-mode acceptEdits \
	--allowedTools Read Edit Write Glob Grep \
	--disallowedTools Bash WebFetch WebSearch Task \
	--max-budget-usd "${CLAUDE_UI_BUDGET_USD:-5}" \
	"${model_args[@]}" \
	--append-system-prompt "$guidelines" >"$output" 2>&1
status=$?

python3 -I - "$output" "$status" <<'PY'
import json, sys
path, status = sys.argv[1], sys.argv[2]
raw = open(path, encoding='utf-8', errors='replace').read()
data = None
for line in reversed(raw.splitlines()):
    line = line.strip()
    if line.startswith('{'):
        try:
            data = json.loads(line)
            break
        except ValueError:
            continue
if data is None:
    print(f'Erreur : réponse illisible de Claude Code (code {status}).')
    print(raw[-3000:])
    sys.exit(1)
models = ', '.join(data.get('modelUsage', {}).keys()) or 'inconnu'
state = 'ÉCHEC' if data.get('is_error') else 'Terminé'
print(f"[Claude Code — {state} — modèle {models} — {data.get('num_turns', '?')} tours — {data.get('duration_ms', 0) / 1000:.0f} s — {data.get('total_cost_usd', 0):.2f} $]")
denied = data.get('permission_denials') or []
if denied:
    print(f"[Actions refusées à Claude : {', '.join(sorted({d.get('tool_name', '?') for d in denied}))}]")
print()
print((data.get('result') or '').strip() or '(aucun compte rendu)')
sys.exit(1 if data.get('is_error') else 0)
PY
result=$?

echo
echo "Fichiers créés ou modifiés par Claude Code :"
changed="$(find . -type f -newer "$marker" \
	-not -path './.git/*' -not -path '*/node_modules/*' -not -path '*/vendor/*' -not -path './build/*' \
	-not -path '*/.dart_tool/*' -not -path './.shilo/*' -not -path './storage/*' -not -path './public/build/*' \
	-not -path './ios/Pods/*' -not -path './.idea/*' 2>/dev/null | sed 's|^\./||' | sort | head -100)"
echo "${changed:-(aucun)}"
exit $result
