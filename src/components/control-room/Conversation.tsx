"use client";

import type { RefObject } from "react";
import ReplyText from "@/src/components/control-room/ReplyText";
import { toExchanges, type ChatMessage } from "@/src/lib/agentChat";

interface ConversationProps {
  agentName: string;
  names: Record<string, string>;
  messages: ChatMessage[];
  loading: boolean;
  thinking: boolean;
  error: string | null;
  listRef: RefObject<HTMLDivElement | null>;
}

/**
 * The newest exchange always sits next to the text field: at the bottom on a
 * large screen, at the top on a phone, where the field comes first. In both
 * cases scroll position 0 is the newest one.
 */
export default function Conversation({
  agentName,
  names,
  messages,
  loading,
  thinking,
  error,
  listRef,
}: ConversationProps) {
  const exchanges = toExchanges(messages);
  return (
    <div
      ref={listRef}
      role="log"
      aria-label={`Conversation with ${agentName}`}
      tabIndex={0}
      className="terminal-scroll flex min-h-12 flex-1 flex-col-reverse gap-5 overflow-y-auto overscroll-contain pr-1 focus-visible:outline-1 focus-visible:outline-cyan-300/60 compact:order-3 compact:flex-col"
    >
      {error && (
        <p className="shrink-0 text-sm text-rose-300">
          Could not load the conversation. <span className="font-mono text-xs">{error}</span>
        </p>
      )}
      {thinking && exchanges.length === 0 && <Thinking agentName={agentName} />}
      {exchanges.length === 0 && !thinking && !error && (
        <p className="shrink-0 text-sm text-slate-400">
          {loading ? "Loading the conversation…" : `No messages yet. Ask ${agentName} something.`}
        </p>
      )}
      {exchanges
        .map((exchange, index) => (
          <div key={exchange[0].runId ?? exchange[0].id} className="flex shrink-0 flex-col gap-2.5">
            {exchange.map((message) =>
              message.role === "user" ? (
                <div
                  key={message.id}
                  className={`max-w-[88%] self-end whitespace-pre-wrap break-words rounded-xl rounded-br-sm px-3 py-2 text-sm text-slate-100 ${
                    message.from ? "bg-violet-500/25" : "bg-slate-700/60"
                  }`}
                >
                  {message.from && (
                    <p className="mb-0.5 text-xs font-medium text-violet-300">
                      {names[message.from] ?? message.from} asks
                    </p>
                  )}
                  {message.text}
                </div>
              ) : (
                <ReplyText key={message.id} text={message.text} />
              ),
            )}
            {thinking && index === exchanges.length - 1 && <Thinking agentName={agentName} />}
          </div>
        ))
        .reverse()}
    </div>
  );
}

function Thinking({ agentName }: { agentName: string }) {
  return (
    <p className="shrink-0 text-sm text-slate-400 motion-safe:animate-pulse">
      {agentName} is thinking…
    </p>
  );
}
