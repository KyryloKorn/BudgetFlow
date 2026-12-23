import assert from "node:assert/strict";
import { test } from "node:test";
import { centsToDecimal, parseCents } from "./money.ts";

test("reads amounts exactly", () => {
  assert.equal(parseCents("0.29"), 29);
  assert.equal(parseCents("1234.5"), 123450);
  assert.equal(parseCents(" 1234 "), 123400);
  assert.equal(parseCents("9999999999.99"), 999_999_999_999);
});

test("refuses anything that is not a plain amount", () => {
  for (const bad of ["", "-1", "1,50", "1.234", "1e5", ".5", "5.", "12a", "10000000000"]) {
    assert.equal(parseCents(bad), null, bad);
  }
});

test("writes amounts and reads them back", () => {
  assert.equal(centsToDecimal(5), "0.05");
  assert.equal(centsToDecimal(-5), "-0.05");
  for (const cents of [0, 1, 99, 100, 123456, 999_999_999_999]) {
    assert.equal(parseCents(centsToDecimal(cents)), cents);
  }
  assert.throws(() => centsToDecimal(1.5), RangeError);
  assert.throws(() => centsToDecimal(1_000_000_000_000), RangeError);
});
