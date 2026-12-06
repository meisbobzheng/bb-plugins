import { describe, expect, it } from "vitest";
import { continueList, indentLines, parseListItem } from "./lists";

describe("parseListItem", () => {
  it("reads bullets, numbers, and nesting from leading whitespace", () => {
    expect(parseListItem("- milk")).toMatchObject({ marker: "-", body: "milk", level: 0, ordered: false });
    expect(parseListItem("    * eggs")).toMatchObject({ marker: "*", body: "eggs", level: 2 });
    expect(parseListItem("\t12) bread")).toMatchObject({ marker: "12)", level: 1, ordered: true });
    expect(parseListItem("-5 degrees")).toBeNull();
    expect(parseListItem("plain text")).toBeNull();
  });
});

describe("indentLines", () => {
  it("indents every selected line and keeps the selection on the same text", () => {
    const value = "- a\n- b\n- c";
    expect(indentLines(value, 5, 11, false)).toEqual({ from: 4, to: 11, insert: "  - b\n  - c", selection: [7, 15] });
  });

  it("outdents by one level and does nothing on an unindented line", () => {
    expect(indentLines("x\n  - b", 5, 5, true)).toEqual({ from: 2, to: 5, insert: "-", selection: [3, 3] });
    expect(indentLines("\n- b", 0, 0, true)).toBeNull();
  });
});

describe("continueList", () => {
  it("starts the next item with the same marker and indent", () => {
    expect(continueList("  - a", 5, 5)).toEqual({ from: 5, to: 5, insert: "\n  - ", selection: [10, 10] });
    expect(continueList("9. a", 4, 4)?.insert).toBe("\n10. ");
  });

  it("outdents an empty nested item and ends an empty top-level list", () => {
    expect(continueList("- a\n  - ", 8, 8)).toEqual({ from: 4, to: 8, insert: "- ", selection: [6, 6] });
    expect(continueList("- a\n- ", 6, 6)).toEqual({ from: 4, to: 6, insert: "", selection: [4, 4] });
  });

  it("leaves Enter alone outside a list item's text", () => {
    expect(continueList("plain", 5, 5)).toBeNull();
    expect(continueList("- a", 1, 1)).toBeNull();
    expect(continueList("- abc", 3, 5)).toBeNull();
  });
});
