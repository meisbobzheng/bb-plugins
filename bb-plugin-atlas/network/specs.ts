export interface SpecRef {
  spec: string;
  clause: string;
  label: string;
}

const REF = /(?:\b(?:TS|TR)\s*)?(\d{2}\.\d{3})(?:\s*§\s*([A-Z]?\d+(?:\.\d+)*(?:\.[A-Z0-9]+)*))?/g;

export function specRefs(text: string): SpecRef[] {
  const out: SpecRef[] = [];
  for (const match of text.matchAll(REF)) {
    const [, spec = "", clause = ""] = match;
    if (out.some((ref) => ref.spec === spec && ref.clause === clause)) continue;
    out.push({ spec, clause, label: clause === "" ? `TS ${spec}` : `TS ${spec} §${clause}` });
  }
  return out;
}
