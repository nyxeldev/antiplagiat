"use client";
import { useId, useState, type ReactNode } from "react";
import { IconUpload } from "../icons";

export function Dropzone({
  label, hint, accept, multiple, onFiles, describedBy, badges, compact, error, icon, pattern = "bg-girih-light",
}: {
  label: string; hint: string; accept: string; multiple?: boolean; onFiles: (files: File[]) => void;
  describedBy?: string; badges?: ReactNode; compact?: boolean; error?: boolean; icon?: ReactNode;
  pattern?: "bg-girih-light" | "bg-girih-soft";
}) {
  const [dragging, setDragging] = useState(false);
  const id = useId();
  return (
    <div
      className={`drop${dragging ? " is-drag" : ""}${error ? " is-error" : ""}`}
      style={compact ? { minHeight: 0, padding: "20px 16px" } : undefined}
      onDragOver={event => { event.preventDefault(); setDragging(true); }}
      onDragLeave={() => setDragging(false)}
      onDrop={event => {
        event.preventDefault(); setDragging(false);
        const files = Array.from(event.dataTransfer.files);
        if (files.length) onFiles(files);
      }}
    >
      {!error && <div className={`drop-pattern ${dragging ? "bg-girih-brand" : pattern}`} aria-hidden="true" />}
      <div className="drop-art" style={compact ? { width: 52, height: 52, marginBottom: 8 } : undefined} aria-hidden="true">
        {icon ?? <IconUpload className="ic" style={compact ? { width: 22, height: 22 } : undefined} />}
      </div>
      <label htmlFor={id} className={compact ? "t-h6" : "t-h3"} style={{ cursor: "pointer", position: "relative" }}>{label}</label>
      {hint && <p className="t-bs c-3" style={{ position: "relative" }}>{hint}</p>}
      {!compact && (
        <span className="btn btn-primary btn-lg" style={{ position: "relative", marginTop: 4, pointerEvents: "none" }} aria-hidden="true">
          <IconUpload className="ic" />Faylni tanlash
        </span>
      )}
      {badges && <div style={{ display: "flex", gap: 8, flexWrap: "wrap", justifyContent: "center", marginTop: 18, position: "relative" }}>{badges}</div>}
      <input id={id} type="file" accept={accept} multiple={multiple} aria-describedby={describedBy}
        style={{ position: "absolute", inset: 0, opacity: 0, cursor: "pointer" }}
        onChange={event => {
          const files = Array.from(event.target.files ?? []); event.target.value = "";
          if (files.length) onFiles(files);
        }} />
    </div>
  );
}
