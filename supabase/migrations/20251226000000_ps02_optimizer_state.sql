-- PS02 Self-Improving Agent state tables.
--
-- Flaw-4 fix: optimizer state (immutable AgentConfig versions, traces,
-- experiment history, optimization-overhead usage) lives in durable Postgres
-- so live optimization / promotion / rollback work on Vercel serverless where
-- the project filesystem is read-only.
--
-- Idempotent: safe to re-run manually via psql or the Supabase SQL editor.

-- 1. Immutable version snapshots -----------------------------------------

create table if not exists optimizer_versions (
  version_id        text primary key,
  parent_id         text,
  config_hash       text not null,
  config            jsonb not null,
  change_description text not null default '',
  base_version_id   text,
  dev_metrics       jsonb,
  heldout_metrics   jsonb,
  promoted          boolean not null default true,
  created_at        timestamptz not null default now()
);

create index if not exists optimizer_versions_created_at_idx
  on optimizer_versions (created_at);

-- Single-row pointer to the currently promoted version (rollback target).
create table if not exists optimizer_state_pointer (
  id         smallint primary key default 1 check (id = 1),
  version_id text not null,
  updated_at timestamptz not null default now()
);

-- 2. Optimizer traces (benchmark + live chat) ----------------------------

create table if not exists optimizer_traces (
  id          bigint generated always as identity primary key,
  run_id      text not null,
  task_id     text not null,
  split       text not null,
  source      text not null,
  category    text not null,
  config_hash text not null,
  version_id  text,
  outcome     text not null,
  trace       jsonb not null,
  created_at  timestamptz not null default now()
);

create index if not exists optimizer_traces_config_split_idx
  on optimizer_traces (config_hash, split, source, created_at);
create index if not exists optimizer_traces_source_created_idx
  on optimizer_traces (source, created_at desc);

-- 3. Experiment history ledger -------------------------------------------

create table if not exists optimizer_experiment_history (
  id          bigint generated always as identity primary key,
  event_name  text not null,
  payload     jsonb not null,
  created_at  timestamptz not null default now()
);

create index if not exists optimizer_history_created_idx
  on optimizer_experiment_history (created_at desc);

-- 4. Optimization-overhead usage ledger (meta-LLM calls) -----------------
-- Agent inference cost is accounted in traces; every optimizer meta call
-- (diagnoser, meta-optimizer proposal, LLM-as-a-Judge) lands here so the
-- PS02 report can separate agent cost from optimization overhead cost.

create table if not exists optimizer_meta_usage (
  id                bigint generated always as identity primary key,
  phase             text not null,
  model             text not null default '',
  purpose           text not null default '',
  prompt_tokens     integer not null default 0,
  completion_tokens integer not null default 0,
  cost_usd          numeric not null default 0,
  tokens_estimated  boolean not null default false,
  created_at        timestamptz not null default now()
);

create index if not exists optimizer_meta_usage_created_idx
  on optimizer_meta_usage (created_at desc);

-- Service-role writes/reads bypass RLS, but deny anon/public access.
alter table optimizer_versions          enable row level security;
alter table optimizer_state_pointer     enable row level security;
alter table optimizer_traces            enable row level security;
alter table optimizer_experiment_history enable row level security;
alter table optimizer_meta_usage        enable row level security;
