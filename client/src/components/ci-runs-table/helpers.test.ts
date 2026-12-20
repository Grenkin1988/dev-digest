import { describe, it, expect } from "vitest";
import { formatDuration, isGithubUrl } from "./helpers";

describe("formatDuration", () => {
  it("renders seconds, minutes and an em dash for no data", () => {
    expect(formatDuration(42)).toBe("42s");
    expect(formatDuration(125)).toBe("2m 5s");
    expect(formatDuration(null)).toBe("—");
    expect(formatDuration(undefined)).toBe("—");
  });
});

describe("isGithubUrl (AC-24, untrusted urls)", () => {
  it("accepts only https://github.com/ urls", () => {
    expect(isGithubUrl("https://github.com/acme/x/actions/runs/1")).toBe(true);
    expect(isGithubUrl("http://github.com/acme/x")).toBe(false);
    expect(isGithubUrl("https://evil.example/https://github.com/")).toBe(false);
    expect(isGithubUrl("javascript:alert(1)")).toBe(false);
    expect(isGithubUrl(null)).toBe(false);
  });
});
