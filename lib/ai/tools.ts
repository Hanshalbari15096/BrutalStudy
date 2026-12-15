import { google } from "@ai-sdk/google";
import { embed, tool } from "ai";
import { z } from "zod";
import {
  createAssignmentGrade,
  createRevisionCard,
  createStudyPlanWithTasks,
  recordPomodoroSession,
  refreshHotChatCache,
  reviewRevisionCard,
  upsertMemoryFact,
} from "@/lib/db/repository";

export function createStudyTools(context: {
  userId: string;
  chatId: string;
  latestUserText?: string;
}) {
  const { userId, chatId, latestUserText = "" } = context;

  return {
    save_memory_fact: tool({
      description:
        "Save a weak topic, misconception, mastered topic, or exam date to student memory.",
      inputSchema: z.object({
        scope: z.enum(["chat", "global"]),
        category: z.enum([
          "weak_topic",
          "mastered_topic",
          "misconception",
          "exam_date",
          "preference",
          "goal",
        ]),
        topic: z.string().min(1),
        fact_text: z.string().min(1),
      }),
      execute: async ({ scope, category, topic, fact_text }) => {
        let embedding: number[] | null = null;
        if (process.env.GOOGLE_GENERATIVE_AI_API_KEY) {
          try {
            const res = await embed({
              model: google.embedding("gemini-embedding-001"),
              value: `${category} ${topic}: ${fact_text}`.slice(0, 800),
              providerOptions: {
                google: {
                  outputDimensionality: 768,
                  taskType: "RETRIEVAL_DOCUMENT",
                },
              },
            });
            embedding = res.embedding;
          } catch {
            embedding = null;
          }
        }

        const fact = await upsertMemoryFact({
          userId,
          chatId: scope === "chat" ? chatId : null,
          category,
          topic,
          factText: fact_text,
          confidence: 0.9,
          embedding,
        });

        if (scope === "chat") {
          await refreshHotChatCache(userId, chatId);
        }

        return { saved: true, scope, fact };
      },
    }),

    create_study_plan: tool({
      description:
        "Create a structured study plan with Pomodoro-sized tasks.",
      inputSchema: z.object({
        title: z.string().min(1),
        exam_date: z.string().optional(),
        daily_hours: z.number().min(0.5).max(16).default(2),
        tasks: z
          .array(
            z.object({
              title: z.string().min(1),
              topic: z.string().min(1),
              estimated_pomodoros: z.number().int().min(1).max(8),
              priority: z.enum(["low", "medium", "high", "jugaad_critical"]),
            })
          )
          .min(1),
      }),
      execute: async ({ title, exam_date, daily_hours, tasks }) => {
        const plan = await createStudyPlanWithTasks(userId, chatId, {
          title,
          exam_date: exam_date ?? null,
          daily_hours,
          tasks,
        });
        return { created: true, plan };
      },
    }),

    control_pomodoro_timer: tool({
      description:
        "Start, pause, reset, or configure the user Pomodoro timer in the UI.",
      inputSchema: z.object({
        action: z.enum(["start", "pause", "reset", "switch_mode"]),
        mode: z.enum(["focus", "short_break", "long_break"]).default("focus"),
        duration_minutes: z.number().int().min(1).max(90).default(25),
        task_title: z.string().optional(),
      }),
      execute: async ({ action, mode, duration_minutes, task_title }) => {
        let sessionId: string | null = null;
        if (action === "start") {
          const recorded = await recordPomodoroSession(userId, {
            mode,
            durationMinutes: duration_minutes,
            completed: false,
          });
          sessionId = recorded.id;
        }

        return {
          action,
          mode,
          duration_minutes,
          task_title: task_title ?? null,
          sessionId,
          executedAt: new Date().toISOString(),
        };
      },
    }),

    schedule_revision_card: tool({
      description:
        "Create an active-recall flashcard scheduled with SM-2 spaced repetition.",
      inputSchema: z.object({
        topic: z.string().min(1),
        front_question: z.string().min(1),
        back_answer: z.string().min(1),
      }),
      execute: async ({ topic, front_question, back_answer }) => {
        const card = await createRevisionCard(userId, chatId, {
          topic,
          front_question,
          back_answer,
        });
        return { created: true, card };
      },
    }),

    log_quiz_result: tool({
      description:
        "Update SM-2 spaced repetition score for a reviewed flashcard (quality 0-5).",
      inputSchema: z.object({
        card_id: z.string().uuid(),
        quality: z.number().int().min(0).max(5),
      }),
      execute: async ({ card_id, quality }) => {
        const card = await reviewRevisionCard(userId, card_id, quality);
        if (!card) {
          return { updated: false, error: "Flashcard not found." };
        }
        return { updated: true, card };
      },
    }),

    submit_grade_report: tool({
      description:
        "Render and persist a structured rubric-based assignment grade scorecard.",
      inputSchema: z.object({
        title: z.string().min(1),
        total_score: z.number(),
        max_score: z.number().default(100),
        criteria: z
          .array(
            z.object({
              criterion: z.string().min(1),
              score: z.number(),
              max: z.number(),
              feedback: z.string(),
            })
          )
          .min(1),
        strengths: z.array(z.string()),
        improvements: z.array(z.string()),
        submission_excerpt: z.string().optional(),
        rubric_summary: z.string().optional(),
      }),
      execute: async ({
        title,
        total_score,
        max_score,
        criteria,
        strengths,
        improvements,
        submission_excerpt,
        rubric_summary,
      }) => {
        const grade = await createAssignmentGrade(userId, chatId, {
          title,
          submission_text:
            submission_excerpt?.trim() ||
            latestUserText.slice(0, 8000) ||
            title,
          rubric_text: rubric_summary ?? null,
          total_score,
          max_score,
          criteria_breakdown: criteria,
          strengths,
          improvements,
        });
        return { saved: true, grade };
      },
    }),

    generate_jugaad_cheatsheet: tool({
      description:
        "Render a structured Exam-Day Jugaad Survival Card in the UI.",
      inputSchema: z.object({
        subject: z.string().min(1),
        hours_remaining: z.number().optional(),
        tier1_must_do: z
          .array(
            z.object({
              topic: z.string().min(1),
              keywords: z.array(z.string()),
              mnemonic: z.string(),
              formula_or_rule: z.string().optional(),
            })
          )
          .min(1),
        skip_list: z.array(z.string()),
      }),
      execute: async ({
        subject,
        hours_remaining,
        tier1_must_do,
        skip_list,
      }) => {
        return {
          generated: true,
          cheatsheet: {
            subject,
            hours_remaining,
            tier1_must_do,
            skip_list,
          },
          generatedAt: new Date().toISOString(),
        };
      },
    }),
  };
}
