# 01 — Data Model & Sync Strategy

## 1. Database Architecture

We use **Supabase PostgreSQL** with the `pgvector` extension enabled as the single source of truth, paired with **Upstash Redis** as an edge-accessible hot cache for active chat windows and rate limiting.

## 2. Core SQL Schema (PostgreSQL + `pgvector`)

Run this migration in Supabase SQL Editor during Phase 2:

```sql
-- Enable extensions
create extension if not exists "uuid-ossp";
create extension if not exists "vector";

-- 1. Users & Study Profile
create table users (
  id uuid primary key default uuid_generate_v4(),
  email text unique,
  display_name text not null default 'Student',
  preferred_language text not null default 'en-IN', -- e.g. 'en', 'hi', 'hinglish', 'mr'
  learning_style text not null default 'step-by-step',
  streak_days int not null default 0,
  total_focus_minutes int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 2. Chats (Chat-Wise Memory Anchor)
create table chats (
  id uuid primary key default uuid_generate_v4(),
  user_id uuid references users(id) on delete cascade,
  title text not null default 'New Study Session',
  subject text,
  active_role text not null default 'doubt_solver',
  rolling_summary text, -- Auto-updated every N turns for low-latency context
  last_summarized_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 3. Messages
create table messages (
  id uuid primary key default uuid_generate_v4(),
  chat_id uuid references chats(id) on delete cascade not null,
  sender text not null check (sender in ('user', 'assistant', 'system')),
  role_used text not null, -- doubt_solver | study_planner | revision_coach | assignment_grader | explainer | jugaad_mode | voice_duplex
  content text not null,
  tool_calls jsonb default '[]'::jsonb,
  latency_ms int,
  created_at timestamptz not null default now()
);

create index idx_messages_chat_created on messages(chat_id, created_at desc);

-- 4. Memory Facts (Chat-Wise + Global Student Knowledge)
create table memory_facts (
  id uuid primary key default uuid_generate_v4(),
  user_id uuid references users(id) on delete cascade not null,
  chat_id uuid references chats(id) on delete set null, -- NULL = global student memory; UUID = chat-scoped memory
  category text not null check (category in ('weak_topic', 'mastered_topic', 'misconception', 'exam_date', 'preference', 'goal')),
  topic text not null,
  fact_text text not null,
  confidence float not null default 0.8,
  embedding vector(768), -- text-embedding-004 dimension
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index idx_memory_facts_user_chat on memory_facts(user_id, chat_id);
create index idx_memory_facts_embedding on memory_facts using hnsw (embedding vector_cosine_ops);

-- 5. Study Plans & Tasks
create table study_plans (
  id uuid primary key default uuid_generate_v4(),
  user_id uuid references users(id) on delete cascade not null,
  chat_id uuid references chats(id) on delete set null,
  title text not null,
  exam_date timestamptz,
  daily_hours numeric(4,1) not null default 2.0,
  created_at timestamptz not null default now()
);

create table study_tasks (
  id uuid primary key default uuid_generate_v4(),
  plan_id uuid references study_plans(id) on delete cascade not null,
  title text not null,
  topic text,
  estimated_pomodoros int not null default 2,
  completed_pomodoros int not null default 0,
  priority text not null default 'medium' check (priority in ('low', 'medium', 'high', 'jugaad_critical')),
  status text not null default 'todo' check (status in ('todo', 'in_progress', 'done')),
  due_at timestamptz,
  created_at timestamptz not null default now()
);

-- 6. Pomodoro Sessions
create table pomodoro_sessions (
  id uuid primary key default uuid_generate_v4(),
  user_id uuid references users(id) on delete cascade not null,
  task_id uuid references study_tasks(id) on delete set null,
  mode text not null check (mode in ('focus', 'short_break', 'long_break')),
  duration_minutes int not null default 25,
  completed boolean not null default false,
  started_at timestamptz not null default now(),
  ended_at timestamptz
);

-- 7. Revision Cards (SM-2 Spaced Repetition)
create table revision_cards (
  id uuid primary key default uuid_generate_v4(),
  user_id uuid references users(id) on delete cascade not null,
  chat_id uuid references chats(id) on delete set null,
  topic text not null,
  front_question text not null,
  back_answer text not null,
  easiness_factor float not null default 2.5,
  interval_days int not null default 1,
  repetitions int not null default 0,
  next_review_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

create index idx_revision_due on revision_cards(user_id, next_review_at);

-- 8. Assignment Grades
create table assignment_grades (
  id uuid primary key default uuid_generate_v4(),
  user_id uuid references users(id) on delete cascade not null,
  chat_id uuid references chats(id) on delete set null,
  title text not null,
  submission_text text not null,
  rubric_text text,
  total_score numeric(5,2) not null,
  max_score numeric(5,2) not null default 100,
  criteria_breakdown jsonb not null, -- [{ criterion, score, max, feedback }]
  strengths jsonb not null default '[]'::jsonb,
  improvements jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now()
);
```

## 3. Sync & State Strategy

### Client-Side Optimistic State (Zustand + `localStorage`)
- **Pomodoro Timer:** Runs locally on `Date.now()` delta timestamps (never `setInterval` tick-counting, which drifts in background tabs). Persisted in `localStorage` so refreshing the browser never kills an active 25-minute block. Syncs to `/api/pomodoro` on start, pause, and completion.
- **Active Chat & Messages:** Optimistically appends the user message to UI immediately (`0ms` perceived lag), streams assistant tokens via SSE, and confirms DB IDs when the stream closes.

### Server-Side Caching (Upstash Redis)
- Key `chat:{chatId}:hot` (TTL: 30 mins): JSON payload containing `{ rolling_summary, recent_messages[12], chat_memory_facts[10] }`.
- On every incoming chat request:
  1. Read `chat:{chatId}:hot` from Redis (`~10ms`).
  2. Cache miss → hydrate from Supabase Postgres and backfill Redis.
  3. Stream LLM reply immediately.
  4. In Next.js `after()`, persist new messages to Postgres, update Redis hot cache, and run async memory extraction.

### Hackathon Auth Shortcut
For a hackathon, avoid blocking judges behind email verification:
- Support **Instant Demo Guest Mode** (auto-creates an anonymous UUID stored in an HTTP-only cookie + `users` row) with an optional one-click **Google / GitHub OAuth** upgrade via Supabase Auth.
