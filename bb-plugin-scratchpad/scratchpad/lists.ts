const INDENT = "  ";
const LIST_ITEM = /^([ \t]*)([-*+•◦▪]|\d{1,9}[.)])([ \t]+)(.*)$/;

export interface ListItem {
  lead: string;
  marker: string;
  gap: string;
  body: string;
  level: number;
  ordered: boolean;
}

export interface TextEdit {
  from: number;
  to: number;
  insert: string;
  selection: [number, number];
}

export function parseListItem(line: string): ListItem | null {
  const match = LIST_ITEM.exec(line);
  if (match === null) return null;
  const [, lead = "", marker = "", gap = "", body = ""] = match;
  return {
    lead,
    marker,
    gap,
    body,
    level: Math.floor(lead.replaceAll("\t", INDENT).length / INDENT.length),
    ordered: /\d/.test(marker),
  };
}

function lineStart(value: string, index: number): number {
  return index === 0 ? 0 : value.lastIndexOf("\n", index - 1) + 1;
}

function lineEnd(value: string, index: number): number {
  const end = value.indexOf("\n", index);
  return end === -1 ? value.length : end;
}

function outdentLine(line: string): string {
  return line.replace(/^( {1,2}|\t)/, "");
}

export function indentLines(value: string, start: number, end: number, outdent: boolean): TextEdit | null {
  const from = lineStart(value, start);
  const block = value.slice(from, end);
  const lines = block.split("\n");
  const changed = lines.map((line) => (outdent ? outdentLine(line) : INDENT + line));
  const insert = changed.join("\n");
  if (insert === block) return null;
  const shift = changed[0]!.length - lines[0]!.length;
  return {
    from,
    to: end,
    insert,
    selection: [Math.max(from, start + shift), end + insert.length - block.length],
  };
}

function nextMarker({ marker, ordered }: ListItem): string {
  return ordered ? `${Number.parseInt(marker, 10) + 1}${marker.slice(-1)}` : marker;
}

export function continueList(value: string, start: number, end: number): TextEdit | null {
  if (start !== end) return null;
  const from = lineStart(value, start);
  const to = lineEnd(value, start);
  const item = parseListItem(value.slice(from, to));
  if (item === null || start < to - item.body.length) return null;
  if (item.body.trim() === "") {
    const insert = item.level > 0 ? outdentLine(item.lead) + item.marker + item.gap : "";
    return { from, to, insert, selection: [from + insert.length, from + insert.length] };
  }
  const insert = `\n${item.lead}${nextMarker(item)}${item.gap}`;
  return { from: start, to: start, insert, selection: [start + insert.length, start + insert.length] };
}

export function applyEdit(textarea: HTMLTextAreaElement, { from, to, insert, selection }: TextEdit): void {
  textarea.setSelectionRange(from, to);
  document.execCommand(insert === "" ? "delete" : "insertText", false, insert);
  textarea.setSelectionRange(...selection);
}
