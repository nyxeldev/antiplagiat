"use client";
import { breakableName } from "../../lib/breakable-name";
import { IconFile, IconFileDocx, IconFilePdf, IconTrash } from "../icons";
import { IconButton, ProgressBar } from "./primitives";
import styles from "./ui.module.css";
const MIB = 1024 * 1024;

export function iconFor(name: string) {
  if (/\.docx$/i.test(name)) return <IconFileDocx />;
  if (/\.pdf$/i.test(name)) return <IconFilePdf />;
  return <IconFile />;
}

export function FileItem({ name, size, onRemove, removeLabel, error, onLight, progress }: {
  name: string; size: number; onRemove: () => void; removeLabel: string; error?: boolean; onLight?: boolean;
  /** 0-100 while uploading, `null` once sent but still awaiting the server, omitted when idle. */
  progress?: number | null;
}) {
  return (
    <div className={`${styles.fileItem} ${error ? styles.error : ""} ${onLight ? styles.onLight : ""}`}>
      <span className={styles.fileIcon}>{iconFor(name)}</span>
      <div className={styles.fileMeta}>
        <div className={styles.name}>{breakableName(name)}</div>
        {progress === undefined
          ? <div className={styles.size}>{(size / MIB).toFixed(2)} MiB</div>
          : <ProgressBar value={progress} onLight={onLight} />}
      </div>
      <IconButton label={removeLabel} icon={<IconTrash />} onLight={onLight} onClick={onRemove} disabled={progress !== undefined} />
    </div>
  );
}
