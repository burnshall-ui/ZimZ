"use client";

import { useCallback, useEffect, useState } from "react";
import { toTask, type Task } from "@/src/lib/tasks";
import type { OpenClawCronAddParams } from "@/src/types/cron";

const REFRESH_MS = 60_000;

async function call(path: string, method = "GET", body?: unknown) {
  const res = await fetch(path, {
    method,
    cache: "no-store",
    ...(body === undefined ? {} : { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.error) throw new Error(data.error ?? `Request failed (${res.status})`);
  return data;
}

export interface TaskList {
  /** null until the first answer has arrived. */
  tasks: Task[] | null;
  error: string | null;
  /** All of these reject with a readable message when the Gateway says no. */
  create: (params: OpenClawCronAddParams) => Promise<void>;
  update: (id: string, patch: Record<string, unknown>) => Promise<void>;
  run: (id: string) => Promise<void>;
  remove: (id: string) => Promise<void>;
}

/**
 * The Gateway's scheduled tasks. It stays the only source: every change is read
 * back, and so is everything it reports itself, which taskEvents counts.
 */
export function useTasks(connected: boolean, taskEvents: number): TaskList {
  const [tasks, setTasks] = useState<Task[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const { jobs } = await call("/api/cron/jobs");
      setTasks((Array.isArray(jobs) ? jobs : []).map(toTask).filter((task): task is Task => task !== null));
      setError(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Failed to load the tasks");
    }
  }, []);

  useEffect(() => {
    const first = setTimeout(load, 0);
    const again = setInterval(load, REFRESH_MS);
    return () => {
      clearTimeout(first);
      clearInterval(again);
    };
  }, [load, connected, taskEvents]);

  const change = useCallback(
    async (path: string, method: string, body?: unknown) => {
      await call(`/api/cron/jobs${path}`, method, body);
      await load();
    },
    [load],
  );

  return {
    tasks,
    error,
    create: useCallback((params) => change("", "POST", params), [change]),
    update: useCallback((id, patch) => change(`/${encodeURIComponent(id)}`, "PATCH", patch), [change]),
    run: useCallback((id) => change(`/${encodeURIComponent(id)}/run`, "POST"), [change]),
    remove: useCallback((id) => change(`/${encodeURIComponent(id)}`, "DELETE"), [change]),
  };
}
