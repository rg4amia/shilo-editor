create extension if not exists pgcrypto;
create extension if not exists pg_trgm;

-- Local repository rule: every read/write is scoped to the active workspace.
-- No RLS here; the data layer enforces workspace isolation per query.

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
