import { deflateRawSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { createAssistant } from "./assistant";
import { applyChanges } from "./changes";
import { demoData, emptyData, type Grant } from "./engine/model";
import { canFinish, estimateKey, exercisesAnswered, isoLimitExcess, reviewSetup, stepStatus } from "./engine/setup";
import { convertExtraction, lowConfidenceCount, selectAll, type Extraction } from "./extraction";
import { xlsxToCsv } from "./xlsx";

const ON = "2026-12-06";
const nothing = { value: null, confidence: "low" as const, source: "" };
const seen = <T>(value: T) => ({ value, confidence: "high" as const, source: "notice.pdf" });

function zip(entries: Record<string, string>): Buffer {
  const locals: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;
  for (const [name, text] of Object.entries(entries)) {
    const data = deflateRawSync(Buffer.from(text));
    const nameBytes = Buffer.from(name);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(8, 8);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt16LE(nameBytes.length, 26);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0);
    entry.writeUInt16LE(8, 10);
    entry.writeUInt32LE(data.length, 20);
    entry.writeUInt16LE(nameBytes.length, 28);
    entry.writeUInt32LE(offset, 42);
    locals.push(local, nameBytes, data);
    central.push(entry, nameBytes);
    offset += 30 + nameBytes.length + data.length;
  }
  const directory = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(Object.keys(entries).length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, directory, end]);
}

function extraction(overrides: Partial<Extraction> = {}): Extraction {
  return {
    company: { name: seen("Acme"), round: seen("Series B"), preferredPrice: seen(8), roundDate: seen("2026-03-01"), postMoneyValuation: seen(400e6), fullyDilutedShares: nothing },
    fmv: [{ date: "2025-01-01", price: 1.2, source: "carta.png" }],
    grants: [
      {
        id: seen("ISO-25"),
        type: seen("ISO" as const),
        grantDate: seen("2025-02-01"),
        shares: seen(20_000),
        strike: seen(1.2),
        vestStart: nothing,
        vestMonths: nothing,
        cliffMonths: nothing,
        vestEvery: nothing,
        expiration: nothing,
        exerciseWindowDays: nothing,
        doubleTrigger: nothing,
      },
    ],
    lots: [{ grantId: "ISO-25", date: seen("2026-03-01"), shares: seen(5_000), fmv: nothing, election83b: nothing }],
    notes: "",
    ...overrides,
  };
}

describe("setup review", () => {
  it("lists everything missing for a new user", () => {
    const review = reviewSetup(emptyData(), ON);
    expect(review.percent).toBe(0);
    expect(review.items.filter((item) => item.status === "missing").map((item) => item.key)).toEqual(["company.name", "company.preferred", "company.fmv", "company.commonShares", "grants", "profile"]);
    expect(canFinish(review)).toBe(false);
    expect(stepStatus(review, "company")).toBe("missing");
  });
  it("scores the demo as complete apart from answered exercises", () => {
    const data = demoData();
    data.setup.confirmed = [exercisesAnswered("NSO-25")];
    const review = reviewSetup(data, ON);
    expect(review.percent).toBe(100);
    expect(canFinish(review)).toBe(true);
  });
  it("counts estimates as half done and explains them", () => {
    const data = demoData();
    data.setup.estimates = [estimateKey.fullyDiluted];
    const review = reviewSetup(data, ON);
    expect(review.items.find((item) => item.key === "company.commonShares")?.status).toBe("estimate");
    expect(review.findings.map((finding) => finding.message)).toContain("Fully diluted shares estimated from valuation ÷ price");
  });
  it("flags an ISO strike below the 409A and exercises without an 83(b)", () => {
    const data = demoData();
    data.grants[1] = { ...data.grants[1]!, strike: 0.5 };
    data.grants[0]!.lots[0] = { ...data.grants[0]!.lots[0]!, election83b: null };
    const keys = reviewSetup(data, ON).findings.map((finding) => finding.key);
    expect(keys).toContain("strike:ISO-23");
    expect(keys).toContain("83b:lot-ee22");
  });
  it("finds years where ISOs exceed the $100K limit", () => {
    const big: Grant = { ...demoData().grants[1]!, id: "ISO-BIG", shares: 400_000, strike: 2 };
    expect(isoLimitExcess([big]).map((entry) => entry.year)).toEqual([2024, 2025, 2026]);
    expect(isoLimitExcess(demoData().grants)).toEqual([]);
  });
});

describe("xlsx", () => {
  it("reads shared strings, inline strings and numbers into CSV", () => {
    const file = zip({
      "xl/workbook.xml": '<workbook><sheets><sheet name="Holdings" sheetId="1"/></sheets></workbook>',
      "xl/sharedStrings.xml": "<sst><si><t>Grant</t></si><si><t>Shares</t></si><si><t>ISO-23, new hire</t></si></sst>",
      "xl/worksheets/sheet1.xml": '<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c></row><row r="2"><c r="A2" t="s"><v>2</v></c><c r="C2"><v>40000</v></c><c r="D2" t="inlineStr"><is><t>a &amp; b</t></is></c></row></sheetData></worksheet>',
    });
    expect(xlsxToCsv(file)).toBe('# Sheet: Holdings\nGrant,Shares\n"ISO-23, new hire",,40000,a & b');
  });
  it("rejects files that are not spreadsheets", () => {
    expect(() => xlsxToCsv(Buffer.from("not a zip"))).toThrow(/zip/);
  });
});

describe("extraction", () => {
  let counter = 0;
  const newId = (prefix: string) => `${prefix}-${++counter}`;
  it("turns an extraction into changes with defaults marked as estimates", () => {
    const { changes, problems } = convertExtraction(extraction(), emptyData(), selectAll(extraction()));
    expect(problems).toEqual([]);
    const data = applyChanges(emptyData(), changes, newId);
    expect(data.company).toMatchObject({ name: "Acme", commonShares: 50_000_000, preferred: { price: 8, round: "Series B", date: "2026-03-01" } });
    expect(data.grants[0]).toMatchObject({ id: "ISO-25", vestStart: "2025-02-01", vestMonths: 48, expiration: "2035-02-01" });
    expect(data.grants[0]?.lots[0]).toMatchObject({ shares: 5_000, fmv: 1.2 });
    expect(data.setup.estimates).toEqual(expect.arrayContaining([estimateKey.fullyDiluted, estimateKey.vestStart("ISO-25"), estimateKey.schedule("ISO-25"), estimateKey.expiration("ISO-25"), estimateKey.window("ISO-25")]));
  });
  it("skips excluded records and reports incomplete ones", () => {
    const partial = extraction({ grants: [{ ...extraction().grants[0]!, strike: nothing }] });
    const { changes, problems } = convertExtraction(partial, emptyData(), { company: false, grants: [true], lots: [false] });
    expect(changes).toEqual([]);
    expect(problems).toEqual(["ISO-25 needs a strike price."]);
  });
  it("updates a matching grant without overwriting its schedule or duplicating lots", () => {
    const data = demoData();
    const again = extraction({
      grants: [{ ...extraction().grants[0]!, id: seen("ISO-23"), grantDate: seen("2023-03-01"), shares: seen(40_000), strike: seen(0.85) }],
      lots: [{ grantId: "ISO-23", date: seen("2024-02-15"), shares: seen(10_000), fmv: seen(1.4), election83b: nothing }],
    });
    const { changes } = convertExtraction(again, data, { company: false, grants: [true], lots: [true] });
    const next = applyChanges(data, changes, newId);
    expect(next.grants.find((grant) => grant.id === "ISO-23")).toMatchObject({ vestStart: "2023-03-01", lots: [expect.objectContaining({ shares: 10_000 })] });
    expect(next.setup.estimates).toEqual([]);
  });
  it("counts low-confidence and missing values", () => {
    expect(lowConfidenceCount(extraction())).toBe(10);
  });
  it("asks claude for an extraction with only the Read tool", async () => {
    let args: readonly string[] = [];
    let stdin = "";
    const assistant = createAssistant({
      claudePath: async () => "claude",
      model: async () => "sonnet",
      timeoutMs: 1000,
      run: async (_command, given, options) => {
        args = given;
        stdin = options.stdin;
        return { code: 0, stderr: "", stdout: JSON.stringify({ type: "result", subtype: "success", structured_output: extraction() }) };
      },
    });
    const result = await assistant.extract({ data: demoData(), on: ON, attachments: [{ name: "holdings.xlsx", base64: zip({ "xl/worksheets/sheet1.xml": "<worksheet/>" }).toString("base64") }] });
    expect(result.company.name.value).toBe("Acme");
    expect(args[args.indexOf("--tools") + 1]).toBe("Read");
    expect(stdin).toMatch(/\/1\/holdings\.xlsx\.csv/);
    expect(stdin).toContain('"id":"ISO-23"');
  });
});
