#!/usr/bin/env bash
# Lance Shilo en développement avec un profil dédié.
# Les variables AZURE_OPENAI_* sont héritées de CE terminal : exportez-les avant de lancer.
# Ce script ne lit, n'affiche ni n'écrit aucune valeur de variable.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
PROFILE="${NOVACODE_PROFILE_DIR:-$HOME/.novacode-dev}"

case "$ROOT" in *" "*) echo "Le chemin du dépôt contient une espace ($ROOT) : la compilation native échouerait." >&2; exit 1;; esac

# Node 24 (.nvmrc) via nvm si disponible.
if [ -s "$HOME/.nvm/nvm.sh" ]; then . "$HOME/.nvm/nvm.sh" >/dev/null 2>&1; (cd "$ROOT" && nvm use >/dev/null 2>&1) || true; fi
# Le libtool GNU (ex. MAMP) casse les builds natifs : préférer celui d'Apple.
export PATH="/usr/bin:$PATH"

for v in AZURE_OPENAI_API_KEY AZURE_OPENAI_URL AZURE_OPENAI_API_VERSION AZURE_OPENAI_DEPLOYMENT; do
  [ -n "${!v:-}" ] || echo "Attention : $v n'est pas définie dans ce terminal." >&2
done

# Le chat natif sert d'interface à l'agent Shilo : il ne doit pas être masqué.
SETTINGS="$PROFILE/data/User/settings.json"
if [ -f "$SETTINGS" ] && grep -q '"chat.disableAIFeatures": *true' "$SETTINGS"; then
  echo "Attention : \"chat.disableAIFeatures\": true dans $SETTINGS masque le chat. Retirez cette ligne." >&2
fi

cd "$ROOT"
# L'extension Copilot du dépôt (exclue des builds publiés) est désactivée en dev : Shilo est l'agent par défaut.
exec ./scripts/code.sh --user-data-dir="$PROFILE/data" --extensions-dir="$PROFILE/extensions" --disable-extension GitHub.copilot-chat "$@"
