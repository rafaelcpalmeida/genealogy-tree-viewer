import { describe, expect, it } from "vitest";
import { decodeGedcom } from "./decode";

function utf8(text: string): ArrayBuffer {
  return new TextEncoder().encode(text).buffer as ArrayBuffer;
}

describe("decodeGedcom", () => {
  it("decodes valid UTF-8 with non-ASCII characters", () => {
    expect(decodeGedcom(utf8("Müller Ærø"))).toBe("Müller Ærø");
  });

  it("falls back to windows-1252 for invalid UTF-8 bytes", () => {
    // 0xE9 is 'é' in windows-1252 but an invalid UTF-8 byte sequence here.
    const bytes = new Uint8Array([0x43, 0x61, 0x66, 0xE9]);
    expect(decodeGedcom(bytes.buffer as ArrayBuffer)).toBe("Café");
  });

  it("returns empty string for an empty buffer", () => {
    expect(decodeGedcom(new ArrayBuffer(0))).toBe("");
  });
});