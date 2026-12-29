"use client";

import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { motion, AnimatePresence } from "framer-motion";

interface ConfirmDialogProps {
  open: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  variant?: "danger" | "default";
  onConfirm: () => void;
  onCancel: () => void;
}

/** Lives directly in the body: the panels it is opened from slide and clip. */
export default function ConfirmDialog({ open, ...dialog }: ConfirmDialogProps) {
  if (typeof document === "undefined") return null;
  return createPortal(<AnimatePresence>{open && <Dialog {...dialog} />}</AnimatePresence>, document.body);
}

function Dialog({
  title,
  message,
  confirmLabel = "Confirm",
  cancelLabel = "Cancel",
  variant = "default",
  onConfirm,
  onCancel,
}: Omit<ConfirmDialogProps, "open">) {
  // The harmless choice has the focus, so a stray Enter destroys nothing.
  const cancel = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    cancel.current?.focus();
  }, []);

  return (
    <motion.div
      role="alertdialog"
      aria-modal="true"
      aria-label={title}
      aria-describedby="confirm-message"
      className="fixed inset-x-0 top-0 z-50 flex h-(--screen-height,100dvh) items-center justify-center bg-[#02060d]/80 p-4 text-slate-100"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.15 }}
      onClick={(event) => event.target === event.currentTarget && onCancel()}
      onKeyDown={(event) => {
        if (event.key !== "Escape") return;
        // Only this dialog closes, not what lies behind it.
        event.stopPropagation();
        onCancel();
      }}
    >
      <div className="holo w-full max-w-sm bg-[#081321] p-5">
        <h2 className="font-[family-name:var(--font-orbitron)] text-base font-bold text-cyan-50">{title}</h2>
        <p id="confirm-message" className="mt-3 break-words text-sm leading-relaxed text-slate-300">{message}</p>
        <div className="mt-6 flex justify-end gap-2">
          <button ref={cancel} type="button" onClick={onCancel} className="holo-button holo-quiet">
            {cancelLabel}
          </button>
          <button type="button" onClick={onConfirm} className={`holo-button ${variant === "danger" ? "holo-danger" : ""}`}>
            {confirmLabel}
          </button>
        </div>
      </div>
    </motion.div>
  );
}
