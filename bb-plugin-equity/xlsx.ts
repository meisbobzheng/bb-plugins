import { inflateRawSync } from "node:zlib";

const END_OF_DIRECTORY = 0x06054b50;
const DIRECTORY_ENTRY = 0x02014b50;
const LOCAL_HEADER = 0x04034b50;

export function unzip(buffer: Buffer): Map<string, Buffer> {
  let end = -1;
  for (let offset = buffer.length - 22; offset >= Math.max(0, buffer.length - 65_557); offset -= 1) {
    if (buffer.readUInt32LE(offset) === END_OF_DIRECTORY) {
      end = offset;
      break;
    }
  }
  if (end < 0) throw new Error("Not a zip archive.");
  const files = new Map<string, Buffer>();
  let cursor = buffer.readUInt32LE(end + 16);
  for (let index = buffer.readUInt16LE(end + 10); index > 0; index -= 1) {
    if (buffer.readUInt32LE(cursor) !== DIRECTORY_ENTRY) throw new Error("Corrupt zip directory.");
    const method = buffer.readUInt16LE(cursor + 10);
    const size = buffer.readUInt32LE(cursor + 20);
    const nameLength = buffer.readUInt16LE(cursor + 28);
    const extraLength = buffer.readUInt16LE(cursor + 30);
    const commentLength = buffer.readUInt16LE(cursor + 32);
    const local = buffer.readUInt32LE(cursor + 42);
    const name = buffer.toString("utf8", cursor + 46, cursor + 46 + nameLength);
    if (buffer.readUInt32LE(local) !== LOCAL_HEADER) throw new Error(`Corrupt zip entry ${name}.`);
    const start = local + 30 + buffer.readUInt16LE(local + 26) + buffer.readUInt16LE(local + 28);
    const raw = buffer.subarray(start, start + size);
    if (method === 0) files.set(name, raw);
    else if (method === 8) files.set(name, inflateRawSync(raw));
    cursor += 46 + nameLength + extraLength + commentLength;
  }
  return files;
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const decode = (text: string) => text.replace(/&(#x?[0-9a-f]+|\w+);/gi, (match, entity: string) => (entity.startsWith("#") ? String.fromCodePoint(Number.parseInt(entity.slice(entity[1] === "x" ? 2 : 1), entity[1] === "x" ? 16 : 10)) : (ENTITIES[entity] ?? match)));
const texts = (xml: string) => [...xml.matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map((match) => decode(match[1] ?? "")).join("");

const column = (ref: string) => [...(ref.match(/^[A-Z]+/)?.[0] ?? "A")].reduce((sum, char) => sum * 26 + char.charCodeAt(0) - 64, 0) - 1;
const csvCell = (value: string) => (/[",\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value);

function sheetCsv(xml: string, shared: readonly string[]): string {
  const rows: string[][] = [];
  for (const row of xml.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)) {
    const cells: string[] = [];
    for (const cell of (row[1] ?? "").matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const attributes = cell[1] ?? "";
      const body = cell[2] ?? "";
      const type = attributes.match(/\bt="(\w+)"/)?.[1];
      const value = body.match(/<v>([\s\S]*?)<\/v>/)?.[1];
      const text = type === "s" ? (shared[Number(value)] ?? "") : type === "inlineStr" ? texts(body) : decode(value ?? "");
      cells[column(attributes.match(/\br="([A-Z]+\d+)"/)?.[1] ?? "")] = text;
    }
    rows.push(Array.from(cells, (value) => csvCell(value ?? "")));
  }
  return rows.map((row) => row.join(",")).join("\n");
}

export function xlsxToCsv(buffer: Buffer): string {
  const files = unzip(buffer);
  const read = (name: string) => files.get(name)?.toString("utf8") ?? "";
  const shared = [...read("xl/sharedStrings.xml").matchAll(/<si>([\s\S]*?)<\/si>/g)].map((match) => texts(match[1] ?? ""));
  const names = [...read("xl/workbook.xml").matchAll(/<sheet\b[^>]*name="([^"]*)"/g)].map((match) => decode(match[1] ?? ""));
  const sheets = [...files.keys()].filter((name) => /^xl\/worksheets\/sheet\d+\.xml$/.test(name)).sort((a, b) => Number(a.match(/\d+/)?.[0]) - Number(b.match(/\d+/)?.[0]));
  if (sheets.length === 0) throw new Error("No worksheets found in the spreadsheet.");
  return sheets.map((sheet, index) => `# Sheet: ${names[index] ?? `Sheet ${index + 1}`}\n${sheetCsv(read(sheet), shared)}`).join("\n\n");
}
