"use client";
import type { ReactNode } from "react";
import { IconTrash } from "../icons";
import { IconButton } from "./primitives";
const MIB = 1024 * 1024;

function extensionOf(name: string) {
  const match = /\.([a-z0-9]+)$/i.exec(name);
  return match ? match[1].toUpperCase() : "";
}

export function FileItem({ name, size, onRemove, removeLabel, error, statusLabel }: {
  name: string; size: number; onRemove: () => void; removeLabel: string; error?: boolean; statusLabel?: ReactNode;
}) {
  const ext = extensionOf(name);
  return (
    <div className="file" style={error ? { borderColor: "var(--red-500)" } : undefined}>
      <span className={`file-ic${ext === "PDF" ? " pdf" : ""}`}>{ext}</span>
      <div className="meta">
        <div className="fname">{name}</div>
        <span className="t-cap c-3 tnum" style={{ display: "flex", gap: 8, alignItems: "center" }}>
          {statusLabel}
          {statusLabel && <span className="c-3">·</span>}
          <span>{(size / MIB).toFixed(1)} MB{ext ? ` · ${ext}` : ""}</span>
        </span>
      </div>
      <IconButton label={removeLabel} icon={<IconTrash className="ic ic-16" />} onClick={onRemove} />
    </div>
  );
}
