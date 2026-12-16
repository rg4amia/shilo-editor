---
name: redaction-document
description: Rédiger un document technique, un dossier ou un rapport (Word docx, PDF, Excel) à partir du code d'un ou plusieurs projets — architecture logicielle, dépendances et bibliothèques, versions cibles, API et endpoints, back-end, sécurité, déploiement, publication sur les stores, cycle de livraison, documentation, présentation, cahier, dossier d'appel d'offres. Use when writing a technical document, report or documentation file from a codebase.
---

# Rédiger un document technique à partir du code

Le lecteur est un décideur, un chef de projet ou un évaluateur : il lit un dossier, pas une sortie d'agent. Il veut des faits précis, chiffrés, rangés, et ce qu'il doit en retenir. Le document doit tenir seul, sans le code sous les yeux.

## 1. Collecter : couvrir toutes les sources avant d'écrire

1. Liste les sources : le projet ouvert **et** chaque dossier que l'utilisateur cite (back-end, autre dépôt, documentation). Un dossier cité hors du projet se lit avec read_file, list_dir, search et read_document en passant son chemin absolu. Ne passe pas à l'écriture tant qu'une source citée n'a pas été lue : si elle est vraiment illisible, dis-le dans le document (« non vérifié ») et dans ta réponse.
2. Pour chaque rubrique demandée, va chercher la preuve dans le fichier qui fait foi, pas dans une doc qui peut être périmée :
   - Mobile Flutter : pubspec.yaml et pubspec.lock (versions réelles), lib/main.dart, lib/core/ (config, réseau, services), lib/features/ (modules), android/app/build.gradle (minSdk, targetSdk, compileSdk, applicationId), ios/Podfile et ios/Runner.xcodeproj/project.pbxproj (IPHONEOS_DEPLOYMENT_TARGET, bundle id), Info.plist (permissions).
   - Autres piles : package.json, composer.json, build.gradle, Podfile, Cargo.toml, go.mod, Dockerfile.
   - Back-end Laravel : composer.json (versions Laravel/PHP), routes/api.php (préfixes, middlewares, throttle), app/Http/Controllers/Api/, app/Http/Middleware/ (authentification), config/*.php propres à l'application, app/Services/ (intégrations : push, SMS, IA, paiement).
   - Publication : .github/workflows/, codemagic.yaml, .gitlab-ci.yml, fastlane/Fastfile, scripts de build. Repère aussi les configurations obsolètes ou contradictoires entre elles.
3. Compte et mesure au lieu de rester vague : nombre de routes (et combien sont protégées), de modules, de contrôleurs, de fichiers source, de paquets ; versions exactes ; délais, limites de débit, intervalles. Une commande de lecture suffit (`grep -c`, `find … | wc -l`, `php artisan route:list --path=api --json` si PHP est disponible).
4. Note au fil de l'eau les incohérences, risques et dettes trouvés : ils formeront la section « Points d'attention ».

## 2. Structurer : suivre exactement le plan demandé

- Reprends les rubriques de la demande comme sections numérotées, dans le même ordre et avec les mêmes intitulés. Ajoute des sous-sections (1.1, 1.2…) pour chaque point que la demande énumère entre parenthèses.
- Ouvre par une **fiche d'identité** en tableau (nom, version en production, technologie, identifiants, versions cibles, back-end, URL d'API, canaux de publication) : l'essentiel en dix lignes.
- Termine par **Points d'attention** (risques et recommandations concrètes) et une ligne **Sources** (dépôts et dossiers analysés, date).
- Pour un document de plus de quatre sections, mets `<!-- toc -->` après le sous-titre.

## 3. Rédiger : un dossier, pas un journal d'exploration

- Phrases complètes, ton neutre et assertif. Pas de « le code visible montre », « plusieurs services utilisent », « on peut supposer ».
- **Pas de chemin de fichier entre parenthèses à chaque phrase.** Cite un fichier seulement quand il est utile au lecteur (le fichier de configuration à modifier, le pipeline à lancer), en `code`. Les sources vont dans la ligne finale « Sources ».
- Chaque affirmation porte un fait vérifié : nom de paquet et version, valeur de configuration, nombre. Ce qui n'a pas pu être vérifié est écrit « non vérifié », jamais deviné.
- Dès qu'une information a plusieurs attributs, fais un tableau :
  - dépendances : Domaine | Paquet (version) | Rôle ;
  - versions cibles : Plateforme | Paramètre | Valeur ;
  - stockage local : Donnée | Technologie | Protection ;
  - API : Domaine | Exemples d'endpoints ;
  - publication : Étape | Déclencheur | Actions.
- Listes à puces « Libellé : explication » pour les mécanismes (gestion d'état, synchronisation, sécurité).
- Explique le *pourquoi* et la conséquence, pas seulement le *quoi* : « minSdk 26, imposé par yandex_mapkit », « jeton stocké haché en SHA-256 : une fuite de la base ne donne pas les jetons ».
- Encadré `>` pour un avertissement important au milieu d'une section.

## 4. Livrer et vérifier

1. Crée le document avec create_document dans le même tour que l'exploration ; ne t'arrête pas sur un plan sauf si l'utilisateur en a demandé un.
2. Si la demande comporte beaucoup de données tabulaires (liste complète des routes, des dépendances), produis aussi un classeur .xlsx compagnon (une feuille par tableau) et mentionne-le dans le document.
3. Relis le résultat avec read_document : chaque section demandée est présente, aucun tableau vide, aucun reste de syntaxe markdown, aucune phrase coupée. Corrige et régénère si besoin.
4. Dans ta réponse : le chemin du document, ses sections en une ligne, les chiffres clés et ce qui reste non vérifié.

## Squelette

```markdown
# <Sujet> (<périmètre>)

*<Rubriques couvertes> — <organisation> — version du <date>*

<!-- toc -->

## Fiche d'identité

| Élément | Valeur |
|---|---|
| Application | … |
| Version en production | … |

## 1. <Première rubrique demandée>

### 1.1 <Point énuméré dans la demande>

…

## N. Points d'attention

- Risque : explication et recommandation.

*Sources : <dépôts et dossiers analysés>.*
```
