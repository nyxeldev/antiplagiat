import { Fragment } from "react";

/** A machine-generated filename (upload, report, corpus document) has no
 * spaces for the browser to wrap at, just `_`/`-`/`.` delimiters it won't
 * treat as break opportunities -- so a narrow column falls back to breaking
 * it anywhere, including mid-word. Inserting a <wbr/> after each delimiter
 * gives the browser a preferred break point there instead, while the
 * surrounding CSS's own `overflow-wrap: anywhere` remains the backstop for
 * a name with no delimiters at all. */
export function breakableName(name: string) {
  const parts = name.split(/(?<=[_.-])/);
  return parts.map((part, index) => (
    <Fragment key={index}>
      {part}
      {index < parts.length - 1 && <wbr />}
    </Fragment>
  ));
}
