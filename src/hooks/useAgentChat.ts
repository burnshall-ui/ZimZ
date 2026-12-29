"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { mergeChat, type ChatMessage, type LiveReply } from "@/src/lib/agentChat";

/**
 * Conversation with one agent. Loads the history when it opens, after every
 * finished reply and when the live connection comes back.
 */
export function useAgentChat(agentId: string, live: LiveReply | undefined, connected: boolean) {
  const [history, setHistory] = useState<ChatMessage[] | null>(null);
  const [loadedRun, setLoadedRun] = useState<string | null>(null);
  const [pending, setPending] = useState<ChatMessage[]>([]);
  const [error, setError] = useState<string | null>(null);

  const finishedRun = live && live.state !== "working" ? live.runId : null;

  useEffect(() => {
    const request = new AbortController();
    const load = async () => {
      try {
        const res = await fetch(`/api/agents/${encodeURIComponent(agentId)}/messages`, {
          signal: request.signal,
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !Array.isArray(data.messages)) {
          throw new Error(data.error ?? `Request failed (${res.status})`);
        }
        setHistory(data.messages);
        setLoadedRun(finishedRun);
        setError(null);
      } catch (cause) {
        if (request.signal.aborted) return;
        setError(cause instanceof Error ? cause.message : "Failed to load messages");
      }
    };
    void load();
    return () => request.abort();
  }, [agentId, finishedRun, connected]);

  const addPrompt = useCallback((text: string, runId: string) => {
    setPending((current) => [...current, { id: `sent-${runId}`, role: "user", text, runId }]);
  }, []);

  const messages = useMemo(
    () => mergeChat(history ?? [], pending, live, loadedRun),
    [history, pending, live, loadedRun],
  );

  // Something was asked last and nothing has come back yet.
  const last = messages.at(-1);
  const thinking =
    live?.state === "working"
      ? !live.text
      : last?.id.startsWith("sent-") === true && last.runId !== live?.runId;

  return { messages, loading: history === null && !error, error, thinking, addPrompt };
}
