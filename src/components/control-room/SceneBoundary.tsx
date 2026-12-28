"use client";

import { Component, type ReactNode } from "react";

interface SceneBoundaryProps {
  children: ReactNode;
  onLeave: () => void;
}

/**
 * The Control Room is the start page. Without this, a browser without WebGL or
 * a model that fails to load would take the whole dashboard down.
 */
export default class SceneBoundary extends Component<SceneBoundaryProps, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: unknown) {
    console.error("[ControlRoom] 3D scene failed:", error);
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="flex h-full flex-col items-center justify-center gap-4 p-6 text-center text-sm text-slate-300">
        <p className="max-w-sm">
          The 3D view could not start. It needs WebGL. Your agents are still available in the list.
        </p>
        <button
          type="button"
          onClick={this.props.onLeave}
          className="rounded-lg border border-cyan-400/40 bg-cyan-500/15 px-4 py-2 font-medium text-cyan-100 hover:bg-cyan-500/25"
        >
          Open list view
        </button>
      </div>
    );
  }
}
