-- BrutalStudy AI — Initial Schema (PostgreSQL + pgvector)
-- Run in Supabase SQL Editor or via Supabase CLI migrations

-- Enable extensions
create extension if not exists "uuid-ossp";
create extension if not exists "vector";

-- 1. Users & Study Profile
create table if not exists users (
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
create table if not exists chats (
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
create table if not exists messages (
  id uuid primary key default uuid_generate_v4(),
  chat_id uuid references chats(id) on delete cascade not null,
  sender text not null check (sender in ('user', 'assistant', 'system')),
  role_used text not null, -- doubt_solver | study_planner | revision_coach | assignment_grader | explainer | jugaad_mode | voice_duplex
  content text not null,
  tool_calls jsonb default '[]'::jsonb,
  latency_ms int,
  created_at timestamptz not null default now()
);

create index if not exists idx_messages_chat_created on messages(chat_id, created_at desc);

-- 4. Memory Facts (Chat-Wise + Global Student Knowledge)
create table if not exists memory_facts (
  id uuid primary key default uuid_generate_v4(),
  user_id uuid references users(id) on delete cascade not null,
  chat_id uuid references chats(id) on delete set null, -- NULL = global student memory; UUID = chat-scoped memory
  category text not null check (category in ('weak_topic', 'mastered_topic', 'misconception', 'exam_date', 'preference', 'goal')),
  topic text not null,
  fact_text text not null,
  confidence float not null default 0.8,
  embedding vector(768), -- gemini-embedding-001 (outputDimensionality=768)
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_memory_facts_user_chat on memory_facts(user_id, chat_id);
create index if not exists idx_memory_facts_embedding on memory_facts using hnsw (embedding vector_cosine_ops);

-- 5. Study Plans & Tasks
create table if not exists study_plans (
  id uuid primary key default uuid_generate_v4(),
  user_id uuid references users(id) on delete cascade not null,
  chat_id uuid references chats(id) on delete set null,
  title text not null,
  exam_date timestamptz,
  daily_hours numeric(4,1) not null default 2.0,
  created_at timestamptz not null default now()
);

create table if not exists study_tasks (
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
create table if not exists pomodoro_sessions (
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
create table if not exists revision_cards (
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

create index if not exists idx_revision_due on revision_cards(user_id, next_review_at);

-- 8. Assignment Grades
create table if not exists assignment_grades (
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

-- 9. pgvector Semantic Search RPC for Tier-3 Global Student Memory
create or replace function match_memory_facts (
  query_embedding vector(768),
  match_user_id uuid,
  match_threshold float default 0.72,
  match_count int default 5
)
returns table (
  id uuid,
  user_id uuid,
  chat_id uuid,
  category text,
  topic text,
  fact_text text,
  confidence float,
  created_at timestamptz,
  updated_at timestamptz,
  similarity float
)
language sql stable
as $$
  select
    mf.id,
    mf.user_id,
    mf.chat_id,
    mf.category,
    mf.topic,
    mf.fact_text,
    mf.confidence,
    mf.created_at,
    mf.updated_at,
    1 - (mf.embedding <=> query_embedding) as similarity
  from memory_facts mf
  where mf.user_id = match_user_id
    and mf.chat_id is null
    and mf.embedding is not null
    and 1 - (mf.embedding <=> query_embedding) >= match_threshold
  order by mf.embedding <=> query_embedding
  limit match_count;
$$;
