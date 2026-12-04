import { describe, it, expect } from "vitest";
import { safeReturnTo } from "./returnTo";

describe("safeReturnTo", () => {
  it("accepts an app-relative path", () => {
    expect(safeReturnTo("/receive/abc")).toBe("/receive/abc");
  });
  it.each(["//evil.com", "/\\evil.com", "/\t/evil.com", "/a\\b", "https://evil.com", "receive/abc", "", 42, undefined, null, {}])(
    "rejects %j",
    (value) => {
      expect(safeReturnTo(value)).toBeNull();
    }
  );
});
