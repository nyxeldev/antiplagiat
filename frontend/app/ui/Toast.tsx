"use client";
import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { IconAlertCircle, IconCheckCircle, IconInfo, IconTriangleAlert, IconX } from "../icons";

type ToastVariant = "info" | "success" | "warning" | "error";
type ToastInput = {
  title: string;
  description?: string;
  variant?: ToastVariant;
  dark?: boolean;
  action?: { label: string; onClick: () => void };
  durationMs?: number;
};
type ToastItem = ToastInput & { id: number };

const VARIANT_ICON = { info: IconInfo, success: IconCheckCircle, warning: IconTriangleAlert, error: IconAlertCircle };
const VARIANT_COLOR: Record<ToastVariant, string> = {
  info: "var(--lapis-600)", success: "var(--green-500)", warning: "var(--amber-500)", error: "var(--red-500)",
};

const ToastContext = createContext<(toast: ToastInput) => void>(() => {});
/** Queues a toast — bottom-right (full-width on mobile), auto-dismisses after `durationMs` (default 4500ms). */
export const useToast = () => useContext(ToastContext);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const nextId = useRef(0);
  const reduced = useReducedMotion();

  const dismiss = useCallback((id: number) => setItems(list => list.filter(t => t.id !== id)), []);

  const push = useCallback((toast: ToastInput) => {
    const id = nextId.current++;
    setItems(list => [...list, { ...toast, id }]);
    window.setTimeout(() => dismiss(id), toast.durationMs ?? 4500);
  }, [dismiss]);

  return (
    <ToastContext.Provider value={push}>
      {children}
      <div role="status" aria-live="polite" className="toast-wrap">
        <AnimatePresence initial={false}>
          {items.map(item => {
            const Icon = VARIANT_ICON[item.variant ?? "info"];
            return (
              <motion.div key={item.id} layout initial={false}
                exit={reduced ? { opacity: 0 } : { opacity: 0, x: 24, transition: { duration: 0.18 } }}
                className={`toast${item.dark ? " toast-dark" : ""}`}>
                <span style={{ color: item.dark ? "var(--green-500)" : VARIANT_COLOR[item.variant ?? "info"], display: "flex" }}>
                  <Icon className="ic" />
                </span>
                <span style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 2 }}>
                  <span className="t-lab" style={item.dark ? { color: "#fff" } : undefined}>{item.title}</span>
                  {item.description && <span className={item.dark ? "t-cap c-inv2" : "t-bs c-2"}>{item.description}</span>}
                  {item.action && (
                    <button type="button" className="t-labs" style={{ textAlign: "left", marginTop: 6, background: "none", border: 0, padding: 0, color: "var(--text-brand)", cursor: "pointer" }}
                      onClick={() => { item.action!.onClick(); dismiss(item.id); }}>
                      {item.action.label}
                    </button>
                  )}
                </span>
                {!item.action && (
                  <button type="button" className="btn btn-ghost btn-icon btn-sm" aria-label="Yopish" onClick={() => dismiss(item.id)}>
                    <IconX className="ic ic-16" />
                  </button>
                )}
              </motion.div>
            );
          })}
        </AnimatePresence>
      </div>
    </ToastContext.Provider>
  );
}
