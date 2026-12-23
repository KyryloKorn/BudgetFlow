import assert from "node:assert/strict";
import { test } from "node:test";
import { detectReceiptType } from "./file-type.ts";

const encoder = new TextEncoder();

const JPEG = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46]);
const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00]);
const WEBP = Uint8Array.from([
  0x52, 0x49, 0x46, 0x46, 0x24, 0x00, 0x00, 0x00,
  0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38, 0x20,
]);
const PDF = encoder.encode("%PDF-1.7\n%\u00e2\u00e3");

test("detects JPEG by its FF D8 FF signature", () => {
  assert.equal(detectReceiptType(JPEG), "image/jpeg");
});

test("detects PNG by its eight-byte signature", () => {
  assert.equal(detectReceiptType(PNG), "image/png");
});

test("detects WEBP by RIFF header plus WEBP tag at offset 8", () => {
  assert.equal(detectReceiptType(WEBP), "image/webp");
});

test("detects PDF by %PDF- at offset 0", () => {
  assert.equal(detectReceiptType(PDF), "application/pdf");
});

test("accepts a JPEG signature that is exactly three bytes long", () => {
  assert.equal(detectReceiptType(Uint8Array.from([0xff, 0xd8, 0xff])), "image/jpeg");
});

test("returns null for an empty buffer", () => {
  assert.equal(detectReceiptType(new Uint8Array(0)), null);
});

test("returns null for JPEG bytes that are too short", () => {
  assert.equal(detectReceiptType(Uint8Array.from([0xff, 0xd8])), null);
});

test("returns null for a PNG signature missing its last byte", () => {
  assert.equal(detectReceiptType(Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a])), null);
});

test("returns null for a RIFF header shorter than 12 bytes", () => {
  assert.equal(detectReceiptType(WEBP.slice(0, 11)), null);
});

test("returns null for a RIFF container that is not WEBP (WAVE)", () => {
  const wave = Uint8Array.from([0x52, 0x49, 0x46, 0x46, 0x24, 0x00, 0x00, 0x00, 0x57, 0x41, 0x56, 0x45]);
  assert.equal(detectReceiptType(wave), null);
});

test("returns null for WEBP tag without RIFF header", () => {
  const bytes = Uint8Array.from(WEBP);
  bytes.set([0x00, 0x00, 0x00, 0x00], 0);
  assert.equal(detectReceiptType(bytes), null);
});

test("returns null for %PDF without the trailing dash", () => {
  assert.equal(detectReceiptType(encoder.encode("%PDF")), null);
});

test("returns null when the PDF marker is not at offset 0", () => {
  assert.equal(detectReceiptType(encoder.encode("xx%PDF-1.4")), null);
});

test("returns null for JPEG-like bytes with a wrong third byte", () => {
  assert.equal(detectReceiptType(Uint8Array.from([0xff, 0xd8, 0x00, 0xe0])), null);
});

test("returns null for unrelated bytes", () => {
  assert.equal(detectReceiptType(encoder.encode("Hello, receipt")), null);
});

test("never throws on short prefixes of each known format", () => {
  for (const sample of [JPEG, PNG, WEBP, PDF]) {
    for (let length = 0; length < 4; length += 1) {
      assert.doesNotThrow(() => detectReceiptType(sample.slice(0, length)));
    }
  }
});
