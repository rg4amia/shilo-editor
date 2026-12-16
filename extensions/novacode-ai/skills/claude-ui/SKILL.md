---
name: claude-ui
description: Générer ou refaire une interface UI/UX (écran, page, composant, formulaire, tableau de bord, maquette, design, mise en page, refonte visuelle, landing page) en la faisant écrire par Claude Code (modèle Claude d'Anthropic) au lieu du modèle de Shilo. Flutter, React, Vue, Inertia, Blade, Tailwind. Use when the user wants UI or UX designed or built, or asks for Claude to do it.
---

# UI/UX écrite par Claude Code

Le code d'interface n'est pas écrit par toi : tu le délègues à Claude Code (le CLI `claude`, modèle Claude d'Anthropic), avec un brief précis. Ton rôle est de préparer ce brief, de lancer la délégation, puis de vérifier et d'intégrer le résultat. N'écris pas toi-même le code d'écran ou de composant, même pour « aller plus vite ». Tu peux seulement corriger une erreur de compilation ou de lint de quelques lignes après coup.

## 1. Préparer le brief (exploration courte)

Explore juste assez pour donner à Claude ce qu'il ne peut pas deviner :
- la pile et la version (pubspec.yaml, package.json, composer.json) ;
- où vont les fichiers : dossier de l'écran, fichier de routes ou de navigation, contrôleur ou état existant à brancher ;
- 1 ou 2 écrans existants à prendre comme modèles, et le fichier de thème ou de tokens ;
- les données réellement disponibles : modèle, champs exacts, endpoint ou contrôleur qui les fournit.

Le brief contient, en français :
1. **Objectif** : l'écran ou le composant, pour quel utilisateur, quelle action principale.
2. **Contexte technique** : pile, fichiers modèles, thème, dossier cible, navigation à mettre à jour.
3. **Contenu et données** : champs exacts (noms du modèle ou de l'API), textes imposés, captures d'écran ou maquettes jointes par l'utilisateur décrites précisément (Claude ne les voit pas).
4. **États et cas** : chargement, vide, erreur, permissions, formulaires et validations.
5. **Contraintes** : ce qu'il ne faut pas toucher, dépendances interdites ou autorisées.
6. **Critères d'acceptation** : liste vérifiable.

## 2. Lancer Claude Code

Une seule commande run_command, depuis la racine du projet, avec le brief en heredoc. Le chemin du script est `<dossier de cette compétence>/claude-ui.sh`, le dossier étant indiqué à la fin du résultat de use_skill :

```bash
bash "<dossier de la compétence>/claude-ui.sh" <<'BRIEF'
Objectif : …
Contexte technique : …
…
BRIEF
```

- Description de la commande : « Générer l'interface avec Claude Code ». Elle demande l'accord de l'utilisateur et peut durer plusieurs minutes (limite : 20 min).
- `CLAUDE_UI_MODEL=sonnet` devant `bash` choisit un autre modèle Claude. Le défaut est le modèle par défaut de Claude Code. `CLAUDE_UI_BUDGET_USD=…` change le plafond de dépense (5 $ par défaut).
- Pour une demande large (plusieurs écrans), fais un appel par écran ou par groupe cohérent, pas un seul brief géant.
- Si le script répond que Claude Code est introuvable ou non connecté, dis-le à l'utilisateur et arrête-toi. Ne te rabats pas sur ton propre code d'interface sans son accord.

## 3. Vérifier et intégrer

1. Lis le compte rendu et la liste « Fichiers créés ou modifiés ». Relis ces fichiers avec read_file.
2. Lance les vérifications du projet sur ces fichiers (`flutter analyze <fichiers>`, `npx tsc --noEmit`, `npm run build`, `php -l`…) et corrige les petites erreurs. Pour une erreur importante, relance claude-ui avec un brief de correction : message d'erreur exact et fichier.
3. Branche ce que Claude a laissé en `TODO(données)` si les données existent, sinon signale-le.
4. Pour une interface web, fais une capture avec screenshot et compare-la au brief.
5. Réponse finale : fichiers produits par Claude Code, ce que tu as corrigé ou branché toi-même, vérifications réellement lancées et leur résultat, coût affiché par le script. Précise que l'annulation de Shilo (« Annuler les modifications du tour ») ne couvre pas les fichiers écrits par Claude Code : git permet de revenir en arrière.
