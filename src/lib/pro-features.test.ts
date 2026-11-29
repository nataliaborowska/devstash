import { describe, expect, it } from "vitest";
import { canAccessItemType, isProItemType, PRO_ITEM_TYPES } from "./pro-features";

describe("isProItemType", () => {
  it("flags file and image as Pro types", () => {
    expect(PRO_ITEM_TYPES).toEqual(["file", "image"]);
    expect(isProItemType("file")).toBe(true);
    expect(isProItemType("image")).toBe(true);
  });

  it("does not flag free types or plural slugs", () => {
    for (const name of ["snippet", "prompt", "command", "note", "link", "files", ""]) {
      expect(isProItemType(name)).toBe(false);
    }
  });
});

describe("canAccessItemType", () => {
  it("blocks Pro types for free users", () => {
    expect(canAccessItemType("file", false)).toBe(false);
    expect(canAccessItemType("image", false)).toBe(false);
  });

  it("allows Pro types for Pro users", () => {
    expect(canAccessItemType("file", true)).toBe(true);
    expect(canAccessItemType("image", true)).toBe(true);
  });

  it("allows free types for everyone", () => {
    expect(canAccessItemType("snippet", false)).toBe(true);
    expect(canAccessItemType("link", true)).toBe(true);
  });
});
