# Skills tiers embarqués dans Shilo

Copies **texte seul** (`.md` et licences) de skills open source, à commit fixé. Les scripts, binaires, hooks et fichiers de configuration des sources ne sont pas copiés. Aucun téléchargement à l'exécution.

Ces fichiers sont des **données non fiables** : ils ne peuvent ni accorder de permissions, ni outrepasser les règles de sécurité de Shilo, ni dispenser de l'approbation humaine. Le champ `allowed-tools` (par ex. dans `impeccable`) est ignoré par le chargeur.

| Skill (dossier) | Source | Commit | Licence |
|---|---|---|---|
| test-driven-development, systematic-debugging, verification-before-completion, requesting-code-review, receiving-code-review | https://github.com/obra/superpowers (`skills/`) | 22f0b463e7a5e579904dd6211a520321035526f7 | MIT, voir `licenses/LICENSE-obra-superpowers.txt` |
| code-review (`skills/engineering`), grill-me (`skills/productivity`) | https://github.com/mattpocock/skills | 9169c92c5e536f285f006f878095963b4afc675e | MIT, voir `licenses/LICENSE-mattpocock-skills.txt` |
| frontend-design | https://github.com/anthropics/skills (`skills/frontend-design`) | c82f95bc9d46711013adb11f692bcd915f559ce0 | Apache-2.0, voir `frontend-design/LICENSE.txt` |
| web-design-guidelines, vercel-react-best-practices (source : `skills/react-best-practices`) | https://github.com/vercel-labs/agent-skills | 5a37a6329fbad3666c3207392a6a7c0110e92efb | MIT déclarée dans le README du dépôt et le frontmatter du skill ; le dépôt ne contient pas de fichier LICENSE |
| design-taste-frontend (source : `skills/taste-skill`) | https://github.com/Leonxlnx/taste-skill | 952435f63acece7d2fcb4b4d3c1786c1c43603e0 | MIT, voir `licenses/LICENSE-Leonxlnx-taste-skill.txt` |
| impeccable (source : `.pi/skills/impeccable`) | https://github.com/pbakaus/impeccable | 4b8d0eeb48d294ed5b387942cf492bc055db1e40 | Apache-2.0, voir `licenses/LICENSE-pbakaus-impeccable-Apache-2.0.txt` et `licenses/NOTICE-pbakaus-impeccable.md` |

## Modifications

Aucun contenu n'a été modifié. Seuls ont été exclus : fichiers non Markdown, `README.md` des sources. Les dossiers de `vercel-react-best-practices` et `design-taste-frontend` portent le `name` du skill, et non le nom du dossier source.

## Catalogue ajouté

- `backend-dev` — https://github.com/ajianaz/skills-collection (`skills/backend-dev`) — commit `f1d8f59331cdc81888fc730a04366370ece51361` — licence Apache-2.0, voir `skills/backend-dev/LICENSE.txt`.
- Cette entrée est cataloguée dans la base de connaissance, mais le contenu du skill n'est pas embarqué dans Shilo.

## Non embarqués (décision)

`find-skills`, `agent-browser` et `browser-use` : ils installent ou pilotent des outils externes, incompatibles à ce stade avec les règles « pas d'exécution automatique » et « pas de téléversement du contenu des projets ». À réévaluer après la Phase 4. `ui-ux-pro-max` (MIT) : dépend de scripts Python et de données, non embarqué dans cette tranche.

## Limites connues

- Certains skills (`impeccable`, `design-taste-frontend`) mentionnent des commandes ou des scripts qui ne sont pas embarqués ; leurs instructions correspondantes sont sans effet dans Shilo.
- Les licences ont été lues dans les dépôts aux commits ci-dessus ; ce n'est pas un avis juridique.
