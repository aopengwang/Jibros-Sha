import { describe, expect, it } from "vitest";
import { CURRENT_VERSION, DEVLOG } from "./devlog";

describe("dev log", () => {
  it("lists versions newest first, each in both languages", () => {
    expect(DEVLOG.length).toBeGreaterThan(0);
    expect(CURRENT_VERSION).toBe(DEVLOG[0].version);
    const versions = DEVLOG.map((e) => e.version);
    expect(new Set(versions).size).toBe(versions.length);
    const num = (v: string) => v.split(".").map(Number);
    for (let i = 1; i < DEVLOG.length; i++) {
      const [a, b] = [num(DEVLOG[i - 1].version), num(DEVLOG[i].version)];
      expect(a[0] > b[0] || (a[0] === b[0] && a[1] > b[1])).toBe(true); // newer first
    }
    for (const e of DEVLOG) {
      expect(e.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(e.en.length).toBeGreaterThan(0);
      expect(e.zh.length).toBe(e.en.length); // (one Chinese line for each English one)
      expect([...e.en, ...e.zh].every((s) => s.trim().length > 0)).toBe(true);
    }
  });
});
