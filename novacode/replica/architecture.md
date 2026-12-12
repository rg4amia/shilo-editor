# Architecture — NovaCode

Date : 2026-12-09
Périmètre : clone du panneau Codex de NovaCode dans une barre latérale secondaire VS Code, avec accueil, historique, conversation et réglages.

## Stack

| Couche | Choix | Pourquoi |
| --- | --- | --- |
| Runtime | TypeScript/Node côté extension VS Code | C’est déjà l’environnement naturel du produit ; pas de serveur supplémentaire à maintenir. |
| UI | Webview HTML/CSS/JS, composants légers | Le panneau reste natif dans VS Code et s’intègre aux commandes et à l’état de la vue. |
| Stockage | SQLite local par workspace | Un seul fichier durable suffit pour l’historique, les réglages et la recherche hors ligne. |
| Réseau IA | Azure OpenAI en streaming | Le comportement observé repose déjà sur un flux de réponses et d’annulation. |
| Index de recherche | FTS/trigram sur la base locale | La recherche dans l’historique doit rester rapide sans service séparé. |
| Auth | Aucune auth applicative distincte | Le workspace local est la frontière de confiance ; pas de compte utilisateur côté panneau. |

Le clone n’a pas besoin d’une architecture cloud pour reproduire la boucle utile : reprendre une conversation, en démarrer une nouvelle, suivre le streaming, et retrouver l’historique.

## Schéma

Règle d’accès : vérification au niveau du dépôt local, dans la couche de persistance, en scoping chaque requête au workspace actif. Pas de RLS, pas de microservice.

### Tables

#### `workspaces`
- Représente un workspace VS Code indexé localement.
- `path` est la clé métier d’isolation.

#### `conversations`
- Une conversation appartient à un workspace.
- Sert à la liste récente, à l’historique complet, à l’épinglage et à l’archivage.
- `status` gère `active`, `archived`, `deleted`.

#### `messages`
- Transcript ordonné de la conversation.
- `sequence` garantit l’ordre des événements et protège le streaming contre les doublons.

#### `attachments`
- Pièces jointes texte, images, fichiers ou collage.
- Liées à une conversation, supprimées avec elle.

#### `workspace_settings`
- Préférences du panneau pour un workspace donné : mode d’accès, effort, modèle, contexte local et animations réduites.

### SQL canonique

```sql
create extension if not exists pgcrypto;
create extension if not exists pg_trgm;

create table workspaces (
  id uuid primary key default gen_random_uuid(),
  path text not null unique,
  name text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table conversations (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  title text not null,
  status text not null default 'active'
    check (status in ('active', 'archived', 'deleted')),
  pinned boolean not null default false,
  model_id text,
  reasoning_effort text not null default 'medium'
    check (reasoning_effort in ('low', 'medium', 'high', 'very_high')),
  access_mode text not null default 'ask'
    check (access_mode in ('ask', 'plan', 'full')),
  message_count integer not null default 0 check (message_count >= 0),
  last_message_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index conversations_workspace_activity_idx on conversations (workspace_id, status, pinned desc, last_message_at desc);
create index conversations_workspace_title_idx on conversations using gin (title gin_trgm_ops);

create table messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references conversations(id) on delete cascade,
  sequence integer not null check (sequence > 0),
  role text not null check (role in ('system', 'user', 'assistant', 'tool')),
  content text not null,
  tool_name text,
  tool_target text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (conversation_id, sequence)
);
create index messages_conversation_sequence_idx on messages (conversation_id, sequence);
create index messages_content_idx on messages using gin (content gin_trgm_ops);

create table attachments (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references conversations(id) on delete cascade,
  kind text not null check (kind in ('text', 'image', 'file', 'paste')),
  uri text not null,
  name text,
  mime_type text,
  size_bytes bigint check (size_bytes is null or size_bytes >= 0),
  sha256 text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index attachments_conversation_idx on attachments (conversation_id);

create table workspace_settings (
  workspace_id uuid primary key references workspaces(id) on delete cascade,
  default_access_mode text not null default 'ask'
    check (default_access_mode in ('ask', 'plan', 'full')),
  default_reasoning_effort text not null default 'medium'
    check (default_reasoning_effort in ('low', 'medium', 'high', 'very_high')),
  default_model_id text,
  show_local_context boolean not null default true,
  reduce_animations boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
```

### Contraintes structurelles trouvées dans la reco
- Une conversation ne vit que dans un workspace ; suppression du workspace = cascade sur conversations, messages, attachments et réglages.
- L’ordre des messages doit être stable, sinon le streaming et la reprise deviennent ambigus.
- La recherche d’historique dépend du titre et du contenu, donc les colonnes filtrées/sortées sont indexées.
- Le mode d’accès et l’effort sont persistés côté panneau, pas recalculés à chaque ouverture.

## API / commandes internes

Il n’y a pas d’API HTTP publique : la surface fonctionnelle est la commande VS Code et le service local du panneau. Les “routes” ci-dessous sont donc des commandes/handlers internes.

| Commande | Ce qu’elle fait | Qui peut l’appeler | Entrée | Sortie | Flux |
| --- | --- | --- | --- | --- | --- |
| `novaCode.openHome` | Ouvre l’accueil avec les conversations récentes | Vue principale | rien | liste des conversations | S01 |
| `novaCode.openHistory` | Ouvre l’historique complet | Vue principale | rien | liste filtrable | S02 |
| `novaCode.openConversation` | Charge une conversation existante | Accueil / historique | `conversationId` | transcript + composer | S01 → S03 / S02 → S03 |
| `novaCode.newConversation` | Crée une conversation vide | Accueil / composer | prompt initial optionnel | `conversationId` | S01 → S03 |
| `novaCode.sendMessage` | Ajoute un message et lance le streaming IA | Composer | `conversationId`, `text`, `attachments[]`, `accessMode`, `reasoningEffort`, `modelId` | flux d’événements + réponse finale | S03 |
| `novaCode.cancelGeneration` | Stoppe le streaming en cours | Composer / barre d’outils | `conversationId` | état annulé | S03 |
| `novaCode.setAccessMode` | Change le niveau d’accès | Composer | `ask|plan|full` | réglage persistant | S01 / S03 |
| `novaCode.setReasoningEffort` | Change l’effort | Composer | `low|medium|high|very_high` | réglage persistant | S01 / S03 |
| `novaCode.setModelDeployment` | Change le déploiement actif | Composer | `modelId` | réglage persistant | S01 / S03 |
| `novaCode.searchHistory` | Recherche dans l’historique | Historique | `query` | résultats classés | S02 |
| `novaCode.pinConversation` | Épingle une conversation | Historique | `conversationId` | conversation mise à jour | S02 |
| `novaCode.archiveConversation` | Archive une conversation | Historique | `conversationId` | conversation mise à jour | S02 |
| `novaCode.deleteConversation` | Supprime une conversation et ses enfants | Historique | `conversationId` | suppression locale | S02 |
| `novaCode.attachFiles` | Ajoute des fichiers ou captures au composer | Composer | fichiers/URI | attachments persistés | S01 / S03 |

### Jobs locaux / tâches de fond
- Recalcul du titre de conversation après réponse IA, en tâche différée.
- Mise à jour de l’index de recherche après chaque mutation.
- Purge des conversations supprimées selon la politique locale de rétention.

## Les points qui mordent

- **Fuseaux horaires et affichage relatif** : stocker toutes les dates en UTC, puis formater l’âge relatif dans le fuseau local du poste.
- **Idempotence** : une reconnexion ou un retry de streaming ne doit pas dupliquer un message utilisateur ni une réponse partielle.
- **Conditions de course** : un envoi et une annulation simultanés peuvent désynchroniser l’état si `sequence` et `updated_at` ne sont pas protégés.
- **Limites Azure** : le 429 doit être visible et non silencieux ; il faut backoff et bouton d’arrêt.
- **Taille de fichiers** : captures et pièces jointes doivent être refusées tôt si elles dépassent la limite locale.
- **Recherche** : l’historique doit rester rapide sur gros workspace, donc index FTS/trigram et mise à jour incrémentale.
- **Reprise temps réel** : le panneau doit reprendre proprement après une coupure sans rejouer toute la conversation.
- **Hors ligne** : l’historique reste lisible, mais l’envoi doit être désactivé ou mis en attente selon la configuration.
- **Multi-workspace** : tous les accès doivent rester scoping au workspace actif ; pas de fuite entre projets.
- **Suppression conforme** : supprimer une conversation doit vraiment effacer messages, pièces jointes et index locaux.

## Ordre de build

### 1. Vertical slice
Écrans : S01, S03
Tables : `workspaces`, `conversations`, `messages`, `workspace_settings`
Commandes : `novaCode.openHome`, `novaCode.newConversation`, `novaCode.sendMessage`, `novaCode.cancelGeneration`
But : ouvrir le panneau, créer une conversation, envoyer un message, voir la réponse streamée, arrêter.

### 2. Must-haves
Écrans : S01, S02, S03, S04
Tables : toutes
Commandes : reprise, historique complet, âge relatif, mode d’accès, effort, contexte local, streaming, annulation.

### 3. Should-haves
Écrans : S01, S02, S03
Tables : toutes
Commandes : recherche, suppression, épinglage, sélecteur de modèle, mentions `@`, collage de captures, filigrane vide.

### 4. Could-haves
Écrans : S01, S02, S03, S04
Tables : toutes
Commandes : archivage, effort très élevé, commandes `/`, indicateur de tokens.

### 5. Fixes de la reco
Écrans : S01, S02, S04
Tables : `conversations`, `workspace_settings`
Commandes : ménage de la barre d’outils, signalisation du contexte local, allègement visuel du niveau d’accès, visibilité du modèle actif.

## Résumé

- Stack : TypeScript/Node dans VS Code + webview + SQLite local par workspace + Azure OpenAI streaming.
- Nombre de tables : 5.
- Nombre de routes/commandes : 14.
- Trois risques principaux : reprise du streaming, isolation par workspace, cohérence de la recherche locale.
- Prochaine étape : `/replica-design`.
