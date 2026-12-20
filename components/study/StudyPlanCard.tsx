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
  jugaad_critical: "bg-[#1E291B] text-white",
  high: "bg-[#4D6943] text-white",
  medium: "bg-[#E9F3E4] text-[#4D6943]",
  low: "bg-[#EEF3E9] text-[#667263]",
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
      <div className="border-b border-[#DFE5DA] px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 bg-white">
        <div className="min-w-0">
          <div className="text-xs font-semibold text-[#1B251A] truncate flex items-center gap-1.5">
            <Calendar className="h-3.5 w-3.5 shrink-0 text-[#4D6943]" />
            {plan.title}
          </div>
          <div className="font-mono text-[10px] text-[#667263] mt-0.5">
            {plan.daily_hours}h/day · {doneCount}/{plan.tasks.length} done
          </div>
        </div>
        {plan.exam_date ? (
          <span className="rounded-md bg-[#E9F3E4] text-[#4D6943] px-2 py-0.5 font-mono text-[10px] font-semibold">
            {new Date(plan.exam_date).toLocaleDateString()}
          </span>
        ) : null}
      </div>

      <div className={`divide-y divide-[#EEF3E9] ${compact ? "max-h-72 overflow-y-auto" : ""}`}>
        {plan.tasks.map((task) => {
          const isDone = task.status === "done";
          return (
            <div
              key={task.id}
              className={`p-3 flex items-start justify-between gap-2.5 ${
                isDone ? "bg-[#F5F9F2] opacity-65" : "bg-white"
              }`}
            >
              <button
                type="button"
                onClick={() => {
                  haptic.tap();
                  onToggleTaskDone(task.id, task.status);
                }}
                aria-label={`Toggle ${task.title}`}
                className="mt-0.5 cursor-pointer shrink-0 text-[#4D6943]"
              >
                {isDone ? (
                  <CheckSquare className="h-4 w-4" />
                ) : (
                  <Square className="h-4 w-4 text-[#667263]" />
                )}
              </button>

              <div className="flex-1 min-w-0 space-y-1">
                <div
                  className={`text-xs font-medium text-[#1B251A] leading-snug ${
                    isDone ? "line-through text-[#667263]" : ""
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
                  <span className="rounded bg-[#F5F9F2] border border-[#DFE5DA] text-[#667263] px-1.5 py-0.5">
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
                  className="brutal-btn cursor-pointer bg-[#4D6943] hover:bg-[#405A37] text-white border-[#4D6943] px-2.5 py-1 text-[10px] inline-flex items-center gap-1 shrink-0"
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
