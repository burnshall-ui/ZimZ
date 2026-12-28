"use client";

import { motion } from "framer-motion";
import { Bot, CalendarClock, LayoutGrid } from "lucide-react";

export type ViewMode = "control" | "grid" | "tasks";

const viewTabs: { id: ViewMode; label: string; Icon: typeof LayoutGrid }[] = [
  { id: "control", label: "Control Room", Icon: Bot },
  { id: "grid", label: "List View", Icon: LayoutGrid },
  { id: "tasks", label: "Tasks", Icon: CalendarClock },
];

interface ViewTabsProps {
  value: ViewMode;
  onChange: (view: ViewMode) => void;
}

export default function ViewTabs({ value, onChange }: ViewTabsProps) {
  return (
    <div className="flex shrink-0 items-center rounded-xl border border-slate-700 bg-slate-900/80 p-1">
      {viewTabs.map(({ id, label, Icon }) => (
        <button
          key={id}
          type="button"
          onClick={() => onChange(id)}
          aria-label={label}
          aria-pressed={value === id}
          className={`relative inline-flex items-center gap-2 rounded-lg px-3 py-2 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-cyan-300 lg:px-4 ${
            value === id ? "text-cyan-200" : "text-slate-400 hover:text-slate-200"
          }`}
        >
          {value === id && (
            <motion.span
              layoutId="view-toggle-indicator"
              className="absolute inset-0 rounded-lg border border-cyan-500/30 bg-cyan-500/15"
              transition={{ type: "spring", stiffness: 500, damping: 30 }}
            />
          )}
          <Icon className="relative h-4 w-4 lg:h-3.5 lg:w-3.5" />
          <span className="relative hidden md:inline">{label}</span>
        </button>
      ))}
    </div>
  );
}
