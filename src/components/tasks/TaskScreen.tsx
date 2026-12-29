"use client";

import { useEffect, useRef, useState } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { ChevronLeft, Plus } from "lucide-react";
import ConfirmDialog from "@/src/components/ConfirmDialog";
import DayTrack from "@/src/components/tasks/DayTrack";
import TaskEditor from "@/src/components/tasks/TaskEditor";
import TaskRow from "@/src/components/tasks/TaskRow";
import { useNow } from "@/src/hooks/useNow";
import type { TaskList } from "@/src/hooks/useTasks";
import { formatSpan } from "@/src/lib/schedule";
import { nextUp } from "@/src/lib/taskDial";
import { formOf, newForm, newTask, taskMessage, taskPatch, type Task } from "@/src/lib/tasks";
import type { Agent } from "@/src/types/agent";

interface TaskScreenProps {
  agents: Agent[];
  list: TaskList;
  onClose: () => void;
}

/** Soonest first, paused ones last. */
const byNextRun = (a: Task, b: Task) =>
  Number(b.enabled) - Number(a.enabled) || (a.nextRun ?? Infinity) - (b.nextRun ?? Infinity) || a.name.localeCompare(b.name);

/** The task schedule as a holographic sheet in front of the room. */
export default function TaskScreen({ agents, list, onClose }: TaskScreenProps) {
  const now = useNow(15_000);
  const still = useReducedMotion();
  const [openId, setOpenId] = useState<string | null>(null);
  const [editing, setEditing] = useState<Task | "new" | null>(null);
  const [deleting, setDeleting] = useState<Task | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const screen = useRef<HTMLDivElement>(null);
  const tasks = [...(list.tasks ?? [])].sort(byNextRun);
  const next = nextUp(tasks, now);
  const names = new Map(agents.map(({ id, name }) => [id, name]));

  useEffect(() => {
    screen.current?.focus();
  }, []);
  // Editor and list share the scroll area, start each of them at the top.
  useEffect(() => {
    if (screen.current) screen.current.scrollTop = 0;
  }, [editing]);
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || deleting) return;
      if (editing) setEditing(null);
      else onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [deleting, editing, onClose]);

  return (
    <motion.div
      ref={screen}
      role="dialog"
      aria-modal="true"
      aria-label="Tasks"
      tabIndex={-1}
      initial={{ opacity: 0, transform: still ? "none" : "scale(1.03)" }}
      animate={{ opacity: 1, transform: "scale(1)" }}
      exit={{ opacity: 0, transform: still ? "none" : "scale(1.03)" }}
      transition={{ duration: 0.22, ease: "easeOut" }}
      className="fixed inset-x-0 top-0 z-30 h-(--screen-height,100dvh) overflow-y-auto overscroll-contain bg-[#040a13]/82 text-slate-100 focus:outline-none"
    >
      <div className="mx-auto flex min-h-full max-w-3xl flex-col gap-4 px-[max(1rem,env(safe-area-inset-left))] pb-[calc(env(safe-area-inset-bottom)+2rem)] pt-[calc(env(safe-area-inset-top)+1rem)]">
        <header className="flex items-center justify-between gap-3">
          <button type="button" onClick={editing ? () => setEditing(null) : onClose} className="holo-button holo-quiet -ml-2">
            <ChevronLeft className="h-4 w-4" />
            {editing ? "Tasks" : "Control Room"}
          </button>
          {!editing && (
            <button type="button" onClick={() => setEditing("new")} className="holo-button">
              <Plus className="h-4 w-4" />
              New task
            </button>
          )}
        </header>

        {editing ? (
          <TaskEditor
            key={editing === "new" ? "new" : editing.id}
            title={editing === "new" ? "New task" : "Edit task"}
            submitLabel={editing === "new" ? "Create" : "Save"}
            agents={agents}
            hasMessage={editing === "new" || taskMessage(editing) !== null}
            initial={
              editing === "new"
                ? newForm(agents[0]?.id ?? "", Intl.DateTimeFormat().resolvedOptions().timeZone)
                : formOf(editing)
            }
            onCancel={() => setEditing(null)}
            onSubmit={async (form) => {
              if (editing === "new") {
                await list.create(newTask(form));
              } else {
                const patch = taskPatch(editing, form);
                if (Object.keys(patch).length) await list.update(editing.id, patch);
              }
              setEditing(null);
            }}
          />
        ) : (
          <>
            <div className="mt-2">
              <h1 className="font-[family-name:var(--font-orbitron)] text-3xl font-black text-cyan-100 [text-shadow:0_0_24px_rgba(34,211,238,0.45)]">
                Tasks
              </h1>
              <p className="mt-1.5 text-sm text-slate-400">
                {next
                  ? `${next.task.name} is next, ${next.at - now < 60_000 ? "any moment now" : `in ${formatSpan(next.at - now)}`}.`
                  : list.tasks
                    ? "Nothing is scheduled."
                    : list.error
                      ? "The schedule is out of reach."
                      : "Loading the schedule…"}
              </p>
            </div>
            {(problem ?? list.error) && <p role="alert" className="text-sm text-rose-300">{problem ?? list.error}</p>}
            {tasks.length > 0 && <DayTrack tasks={tasks} now={now} focus={openId} />}
            <ul className="space-y-2.5">
              {tasks.map((task) => (
                <TaskRow
                  key={task.id}
                  task={task}
                  now={now}
                  agentName={task.agentId ? (names.get(task.agentId) ?? task.agentId) : "Default agent"}
                  open={openId === task.id}
                  onToggle={() => setOpenId((current) => (current === task.id ? null : task.id))}
                  onEdit={() => setEditing(task)}
                  onDelete={() => setDeleting(task)}
                  onRun={() => list.run(task.id)}
                  onEnable={(enabled) => list.update(task.id, { enabled })}
                />
              ))}
            </ul>
            {list.tasks?.length === 0 && (
              <p className="holo p-6 text-sm text-slate-300">
                No tasks yet. Create one, and an agent will do it for you at the time you choose.
              </p>
            )}
          </>
        )}
      </div>
      <ConfirmDialog
        open={deleting !== null}
        title="Delete task?"
        message={`"${deleting?.name}" will not run any more. This cannot be undone.`}
        confirmLabel="Delete task"
        cancelLabel="Keep"
        variant="danger"
        onConfirm={async () => {
          const task = deleting!;
          setDeleting(null);
          setProblem(null);
          try {
            await list.remove(task.id);
          } catch (cause) {
            setProblem(cause instanceof Error ? cause.message : "Deleting failed");
          }
        }}
        onCancel={() => setDeleting(null)}
      />
    </motion.div>
  );
}
