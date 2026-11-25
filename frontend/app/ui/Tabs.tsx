"use client";
import { useId, type ReactNode } from "react";

export function Tabs({
  items, active, onChange,
}: { items: { id: string; label: ReactNode }[]; active: string; onChange: (id: string) => void }) {
  const name = useId();
  return (
    <div role="tablist" aria-label="Qarash" className="tabs">
      {items.map(item => (
        <button key={item.id} type="button" role="tab" id={`${name}-${item.id}`} aria-selected={active === item.id}
          aria-controls={`${name}-panel-${item.id}`} className={`tab${active === item.id ? " is-on" : ""}`} onClick={() => onChange(item.id)}>
          {item.label}
        </button>
      ))}
    </div>
  );
}

export function TabPanel({ id, active, children }: { id: string; active: string; children: ReactNode }) {
  if (id !== active) return null;
  return <div role="tabpanel" id={`panel-${id}`}>{children}</div>;
}
