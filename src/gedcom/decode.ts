// GEDCOM exports are often windows-1252; UTF-8 strict decoding distinguishes them reliably.
export function decodeGedcom(buffer: ArrayBuffer): string {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(buffer);
  } catch {
    return new TextDecoder("windows-1252").decode(buffer);
  }
}