"use client";
import { AnimatePresence, motion } from "framer-motion";
import { useEffect, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { EASE_OUT } from "../motion";
import { Button } from "./primitives";

const FOCUSABLE = 'a[href],button:not([disabled]),textarea,input,select,[tabindex]:not([tabindex="-1"])';

/** Accessible modal: traps focus, closes on Escape, restores focus to the
 * trigger on close, blocks interaction with the page behind it. Rendered
 * through a portal so it always sits above everything else. */
export function Dialog({ open, onClose, title, children, footer, wide, width }: { open: boolean; onClose: () => void; title: string; children: ReactNode; footer?: ReactNode; wide?: boolean; width?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const trigger = useRef<Element | null>(null);
  const onCloseRef = useRef(onClose);
  useEffect(() => { onCloseRef.current = onClose; });

  useEffect(() => {
    if (!open) return;
    trigger.current = document.activeElement;
    const node = ref.current;
    const focusables = () => Array.from(node?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? []);
    focusables()[0]?.focus();
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") { onCloseRef.current(); return; }
      if (event.key !== "Tab") return;
      const items = focusables(); if (!items.length) return;
      const first = items[0], last = items[items.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    }
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      (trigger.current as HTMLElement | null)?.focus?.();
    };
    // Deliberately excludes onClose: that function is recreated on every
    // render of the caller, and re-running this effect per keystroke would
    // steal focus away from whatever input the user is typing into.
  }, [open]);

  if (typeof document === "undefined") return null;
  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div className="overlay" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
          transition={{ duration: 0.18 }} onMouseDown={event => { if (event.target === event.currentTarget) onClose(); }}>
          <motion.div ref={ref} role="dialog" aria-modal="true" aria-labelledby="dialog-title"
            className="modal" style={width ? { width, maxWidth: "100%" } : wide ? { width: "min(52rem, 100%)", maxHeight: "90vh" } : undefined}
            initial={{ opacity: 0, scale: 0.96, y: 8 }} animate={{ opacity: 1, scale: 1, y: 0 }} exit={{ opacity: 0, scale: 0.96, y: 8 }}
            transition={{ duration: 0.22, ease: EASE_OUT }}>
            <div className="modal-hd">
              <h2 id="dialog-title" className="t-h4">{title}</h2>
            </div>
            <div className="modal-bd">{children}</div>
            {footer && <div className="modal-ft">{footer}</div>}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  );
}

export function ConfirmDialog({
  open, onClose, onConfirm, title, description, confirmLabel = "Tasdiqlash", busy,
}: { open: boolean; onClose: () => void; onConfirm: () => void; title: string; description: ReactNode; confirmLabel?: string; busy?: boolean }) {
  return (
    <Dialog open={open} onClose={onClose} title={title} footer={<>
      <Button variant="secondary" onClick={onClose} disabled={busy}>Bekor qilish</Button>
      <Button variant="destructive" onClick={onConfirm} loading={busy}>{confirmLabel}</Button>
    </>}>
      <p className="t-b c-2">{description}</p>
    </Dialog>
  );
}
