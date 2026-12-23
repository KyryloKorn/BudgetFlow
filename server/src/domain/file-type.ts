export type ReceiptMime = "image/jpeg" | "image/png" | "image/webp" | "application/pdf";

const JPEG_SIGNATURE: readonly number[] = [0xff, 0xd8, 0xff];
const PNG_SIGNATURE: readonly number[] = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const RIFF_TAG: readonly number[] = asciiBytes("RIFF");
const WEBP_TAG: readonly number[] = asciiBytes("WEBP");
const PDF_SIGNATURE: readonly number[] = asciiBytes("%PDF-");
const WEBP_TAG_OFFSET = 8;

const DETECTORS: ReadonlyArray<readonly [ReceiptMime, (data: Uint8Array) => boolean]> = [
  ["image/jpeg", (data) => hasBytesAt(data, 0, JPEG_SIGNATURE)],
  ["image/png", (data) => hasBytesAt(data, 0, PNG_SIGNATURE)],
  ["image/webp", isWebp],
  ["application/pdf", (data) => hasBytesAt(data, 0, PDF_SIGNATURE)],
];

export function detectReceiptType(data: Uint8Array): ReceiptMime | null {
  const match = DETECTORS.find(([, matches]) => matches(data));
  return match ? match[0] : null;
}

function isWebp(data: Uint8Array): boolean {
  return hasBytesAt(data, 0, RIFF_TAG) && hasBytesAt(data, WEBP_TAG_OFFSET, WEBP_TAG);
}

function hasBytesAt(data: Uint8Array, offset: number, expected: readonly number[]): boolean {
  if (data.length < offset + expected.length) {
    return false;
  }
  return expected.every((byte, index) => data[offset + index] === byte);
}

function asciiBytes(text: string): number[] {
  return Array.from(text, (character) => character.charCodeAt(0));
}
