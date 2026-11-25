"use client";
import { useId, useState, type ReactNode } from "react";
import { IconUpload } from "../icons";

export function Dropzone({
  label, hint, accept, multiple, onFiles, describedBy,
}: { label: string; hint: string; accept: string; multiple?: boolean; onFiles: (files: File[]) => void; describedBy?: string }) {
  const [dragging, setDragging] = useState(false);
  const id = useId();
  return (
    <div
      className={`drop bg-girih-light${dragging ? " is-drag" : ""}`}
      onDragOver={event => { event.preventDefault(); setDragging(true); }}
      onDragLeave={() => setDragging(false)}
      onDrop={event => {
        event.preventDefault(); setDragging(false);
        const files = Array.from(event.dataTransfer.files);
        if (files.length) onFiles(files);
      }}
    >
      <div className="drop-art" aria-hidden="true"><IconUpload className="ic ic-24" /></div>
      <label htmlFor={id} className="t-h5" style={{ cursor: "pointer" }}>{label}</label>
      <p className="t-bs c-3">{hint}</p>
      <input id={id} type="file" accept={accept} multiple={multiple} aria-describedby={describedBy}
        style={{ position: "absolute", inset: 0, opacity: 0, cursor: "pointer" }}
        onChange={event => {
          const files = Array.from(event.target.files ?? []); event.target.value = "";
          if (files.length) onFiles(files);
        }} />
    </div>
  );
}

export function StepBadge({ step, children }: { step: number; children: ReactNode }) {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 12 }}>
      <span className="t-mono" style={{
        display: "grid", placeItems: "center", width: 28, height: 28, borderRadius: 999,
        background: "var(--bg-brand-subtle)", color: "var(--text-brand)", fontWeight: 700, flex: "none",
      }}>{step}</span>
      <h3 className="t-h5">{children}</h3>
    </div>
  );
}
