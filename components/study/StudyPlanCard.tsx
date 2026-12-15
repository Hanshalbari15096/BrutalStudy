"use client";

import { Calendar, CheckSquare, Play, Square } from "lucide-react";
import type { StudyPlanWithTasks, TaskPriority, TaskStatus } from "@/lib/db/types";
import { haptic } from "@/lib/haptics";

interface StudyPlanCardProps {
  plan: StudyPlanWithTasks;
  compact?: boolean;
  onStartTask: (taskId: string, taskTitle: string) => void;
  onToggleTaskDone: (taskId: string, currentStatus: TaskStatus) => void;
}

const PRIORITY_BADGE: Record<TaskPriority, string> = {
  jugaad_critical: "bg-[#2E1434] text-white",
  high: "bg-[#4B2354] text-white",
  medium: "bg-[#F2E5F6] text-[#4B2354]",
  low: "bg-[#F3F1F5] text-[#6B6671]",
};

export function StudyPlanCard({
  plan,
  compact = false,
  onStartTask,
  onToggleTaskDone,
}: StudyPlanCardProps) {
  const doneCount = plan.tasks.filter((t) => t.status === "done").length;

  return (
    <div className="brutal-card overflow-hidden">
      <div className="border-b border-[#E6E2EC] px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 bg-white">
        <div className="min-w-0">
          <div className="text-xs font-semibold text-[#141216] truncate flex items-center gap-1.5">
            <Calendar className="h-3.5 w-3.5 shrink-0 text-[#4B2354]" />
            {plan.title}
          </div>
          <div className="font-mono text-[10px] text-[#6B6671] mt-0.5">
            {plan.daily_hours}h/day · {doneCount}/{plan.tasks.length} done
          </div>
        </div>
        {plan.exam_date ? (
          <span className="rounded-md bg-[#F2E5F6] text-[#4B2354] px-2 py-0.5 font-mono text-[10px] font-semibold">
            {new Date(plan.exam_date).toLocaleDateString()}
          </span>
        ) : null}
      </div>

      <div className={`divide-y divide-[#F0ECF5] ${compact ? "max-h-72 overflow-y-auto" : ""}`}>
        {plan.tasks.map((task) => {
          const isDone = task.status === "done";
          return (
            <div
              key={task.id}
              className={`p-3 flex items-start justify-between gap-2.5 ${
                isDone ? "bg-[#FAF9FB] opacity-65" : "bg-white"
              }`}
            >
              <button
                type="button"
                onClick={() => {
                  haptic.tap();
                  onToggleTaskDone(task.id, task.status);
                }}
                aria-label={`Toggle ${task.title}`}
                className="mt-0.5 cursor-pointer shrink-0 text-[#4B2354]"
              >
                {isDone ? (
                  <CheckSquare className="h-4 w-4" />
                ) : (
                  <Square className="h-4 w-4 text-[#8E8995]" />
                )}
              </button>

              <div className="flex-1 min-w-0 space-y-1">
                <div
                  className={`text-xs font-medium text-[#141216] leading-snug ${
                    isDone ? "line-through text-[#6B6671]" : ""
                  }`}
                >
                  {task.title}
                </div>
                <div className="flex flex-wrap items-center gap-1.5 font-mono text-[10px] font-medium">
                  <span
                    className={`rounded px-1.5 py-0.5 uppercase ${PRIORITY_BADGE[task.priority]}`}
                  >
                    {task.priority === "jugaad_critical" ? "Critical" : task.priority}
                  </span>
                  <span className="rounded bg-[#FAF9FB] border border-[#E6E2EC] text-[#6B6671] px-1.5 py-0.5">
                    {task.completed_pomodoros}/{task.estimated_pomodoros} pomo
                  </span>
                </div>
              </div>

              {!isDone ? (
                <button
                  type="button"
                  onClick={() => {
                    haptic.start();
                    onStartTask(task.id, task.title);
                  }}
                  title="Start 25m Pomodoro block on this task"
                  className="brutal-btn cursor-pointer bg-[#4B2354] hover:bg-[#5C2D67] text-white border-[#4B2354] px-2.5 py-1 text-[10px] inline-flex items-center gap-1 shrink-0"
                >
                  <Play className="h-3 w-3" />
                  Start
                </button>
              ) : null}
            </div>
          );
        })}
      </div>
    </div>
  );
}
