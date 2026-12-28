"use client";

import dynamic from "next/dynamic";
import { useState } from "react";
import { MousePointerClick } from "lucide-react";
import PromptPanel from "@/src/components/control-room/PromptPanel";
import type { Agent } from "@/src/types/agent";

// three.js touches window and WebGL, so the scene only ever renders in the browser.
const ControlRoomScene = dynamic(
  () => import("@/src/components/control-room/ControlRoomScene"),
  {
    ssr: false,
    loading: () => (
      <div className="flex h-full items-center justify-center text-sm text-slate-500">
        Booting Control Room…
      </div>
    ),
  },
);

interface ControlRoomProps {
  agents: Agent[];
}

export default function ControlRoom({ agents }: ControlRoomProps) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  // Look the agent up on every render so the panel follows live status updates.
  const selected = agents.find((a) => a.id === selectedId) ?? null;

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
      <div className="aspect-[4/3] sm:aspect-auto sm:h-[clamp(300px,52vh,640px)] lg:h-[clamp(320px,60vh,640px)] overflow-hidden rounded-xl border border-slate-800 bg-[#070d16]">
        {agents.length === 0 ? (
          <div className="flex h-full items-center justify-center text-sm text-slate-500">
            No agents yet
          </div>
        ) : (
          <ControlRoomScene
            agents={agents}
            selectedId={selected?.id ?? null}
            onSelect={setSelectedId}
            onDeselect={() => setSelectedId(null)}
          />
        )}
      </div>

      {selected ? (
        <PromptPanel
          key={selected.id}
          agent={selected}
          onClose={() => setSelectedId(null)}
        />
      ) : (
        <div className="flex items-center justify-center gap-2 rounded-xl border border-dashed border-slate-800 p-6 text-sm text-slate-500">
          <MousePointerClick className="h-4 w-4" />
          Tap an agent to send a prompt
        </div>
      )}
    </div>
  );
}
