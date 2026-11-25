"use client";
import { IconTrash } from "../icons";
import { IconButton } from "./primitives";
const MIB = 1024 * 1024;

function extensionOf(name: string) {
  const match = /\.([a-z0-9]+)$/i.exec(name);
  return match ? match[1].toUpperCase() : "";
}

export function FileItem({ name, size, onRemove, removeLabel, error }: { name: string; size: number; onRemove: () => void; removeLabel: string; error?: boolean }) {
  const ext = extensionOf(name);
  return (
    <div className="file" style={error ? { borderColor: "var(--red-500)" } : undefined}>
      <span className={`file-ic${ext === "PDF" ? " pdf" : ""}`}>{ext}</span>
      <div className="meta">
        <div className="fname">{name}</div>
        <div className="t-cap c-3">{(size / MIB).toFixed(2)} MiB</div>
      </div>
      <IconButton label={removeLabel} icon={<IconTrash className="ic ic-16" />} onClick={onRemove} />
    </div>
  );
}
