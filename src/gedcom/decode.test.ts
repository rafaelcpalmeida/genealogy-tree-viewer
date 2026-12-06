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

  it("maps windows-1252-undefined bytes to C1 control characters, not U+FFFD", () => {
    // 0x81 is undefined in windows-1252; the WHATWG decoder maps it to U+0081.
    // Alone it is invalid UTF-8, so the fallback path runs.
    const bytes = new Uint8Array([0x81]);
    expect(decodeGedcom(bytes.buffer as ArrayBuffer)).toBe("\u0081");
  });

  it("strips a UTF-8 BOM and decodes the rest correctly", () => {
    const bytes = new Uint8Array([0xEF, 0xBB, 0xbf, ...new TextEncoder().encode("Hello")]);
    expect(decodeGedcom(bytes.buffer as ArrayBuffer)).toBe("Hello");
  });

  it("returns empty string for an empty buffer", () => {
    expect(decodeGedcom(new ArrayBuffer(0))).toBe("");
  });
});