export type MemoryCategory =
  | "weak_topic"
  | "mastered_topic"
  | "misconception"
  | "exam_date"
  | "preference"
  | "goal";

export type TaskPriority = "low" | "medium" | "high" | "jugaad_critical";
export type TaskStatus = "todo" | "in_progress" | "done";
export type PomodoroMode = "focus" | "short_break" | "long_break";

export interface DbUser {
  id: string;
  email: string | null;
  display_name: string;
  preferred_language: string;
  learning_style: string;
  streak_days: number;
  total_focus_minutes: number;
  created_at: string;
  updated_at: string;
}

export interface DbChat {
  id: string;
  user_id: string;
  title: string;
  subject: string | null;
  active_role: string;
  rolling_summary: string | null;
  last_summarized_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface DbMessage {
  id: string;
  chat_id: string;
  sender: "user" | "assistant" | "system";
  role_used: string;
  content: string;
  tool_calls?: unknown[];
  latency_ms?: number | null;
  created_at: string;
}

export interface DbMemoryFact {
  id: string;
  user_id: string;
  chat_id: string | null;
  category: MemoryCategory;
  topic: string;
  fact_text: string;
  confidence: number;
  created_at: string;
  updated_at: string;
  similarity?: number;
}

export interface DbStudyPlan {
  id: string;
  user_id: string;
  chat_id: string | null;
  title: string;
  exam_date: string | null;
  daily_hours: number;
  created_at: string;
}

export interface DbStudyTask {
  id: string;
  plan_id: string;
  title: string;
  topic: string | null;
  estimated_pomodoros: number;
  completed_pomodoros: number;
  priority: TaskPriority;
  status: TaskStatus;
  due_at: string | null;
  created_at: string;
}

export interface StudyPlanWithTasks extends DbStudyPlan {
  tasks: DbStudyTask[];
}

export interface DbPomodoroSession {
  id: string;
  user_id: string;
  task_id: string | null;
  mode: PomodoroMode;
  duration_minutes: number;
  completed: boolean;
  started_at: string;
  ended_at: string | null;
}

export interface DbRevisionCard {
  id: string;
  user_id: string;
  chat_id: string | null;
  topic: string;
  front_question: string;
  back_answer: string;
  easiness_factor: number;
  interval_days: number;
  repetitions: number;
  next_review_at: string;
  created_at: string;
}

export interface GradeCriterion {
  criterion: string;
  score: number;
  max: number;
  feedback: string;
}

export interface DbAssignmentGrade {
  id: string;
  user_id: string;
  chat_id: string | null;
  title: string;
  submission_text: string;
  rubric_text: string | null;
  total_score: number;
  max_score: number;
  criteria_breakdown: GradeCriterion[];
  strengths: string[];
  improvements: string[];
  created_at: string;
}

export interface JugaadTier1Item {
  topic: string;
  keywords: string[];
  mnemonic: string;
  formula_or_rule?: string;
}

export interface JugaadCheatsheet {
  subject: string;
  hours_remaining?: number;
  tier1_must_do: JugaadTier1Item[];
  skip_list: string[];
}

export interface HotChatCache {
  rolling_summary: string | null;
  recent_messages: Array<{
    id: string;
    sender: "user" | "assistant" | "system";
    role_used: string;
    content: string;
    created_at: string;
  }>;
  chat_memory_facts: DbMemoryFact[];
  updated_at: string;
}
