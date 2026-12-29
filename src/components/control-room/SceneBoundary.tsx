"use client";

import { Component, type ReactNode } from "react";

interface SceneBoundaryProps {
  children: ReactNode;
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
      <p className="mx-auto flex h-1/2 max-w-sm items-end p-6 text-center text-sm text-slate-300">
        The 3D view could not start. It needs WebGL. Your agents and tasks still work, pick one below.
      </p>
    );
  }
}
