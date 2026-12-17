import { test } from "node:test";
import assert from "node:assert/strict";
import { isCacNumber, isServiceCategory, normaliseNigerianPhone, parseBrands, providerPlace, serviceLabel } from "@/lib/services";

test("Nigerian mobile numbers are stored as 0XXXXXXXXXX", () => {
  assert.equal(normaliseNigerianPhone("0803 123 4567"), "08031234567");
  assert.equal(normaliseNigerianPhone("+234 803-123-4567"), "08031234567");
  assert.equal(normaliseNigerianPhone("2349051234567"), "09051234567");
  assert.equal(normaliseNigerianPhone("0703 825 9694"), "07038259694");
});

test("numbers that can't be Nigerian mobiles are refused", () => {
  assert.equal(normaliseNigerianPhone("12345"), null);
  assert.equal(normaliseNigerianPhone("01 234 5678"), null);
  assert.equal(normaliseNigerianPhone("+44 7700 900123"), null);
  assert.equal(normaliseNigerianPhone("0603 123 4567"), null);
});

test("service types match the directory's list", () => {
  assert.ok(isServiceCategory("mechanics"));
  assert.ok(!isServiceCategory("massage"));
  assert.ok(!isServiceCategory(undefined));
  assert.equal(serviceLabel("ac-technicians"), "AC technicians");
});

test("CAC numbers", () => {
  assert.ok(isCacNumber("RC 123456"));
  assert.ok(isCacNumber("bn-1234567"));
  assert.ok(isCacNumber("1234567"));
  assert.ok(!isCacNumber("RC12"));
  assert.ok(!isCacNumber("hello"));
});

test("brands are trimmed, de-duplicated and capped", () => {
  assert.deepEqual(parseBrands(" Toyota, lexus ,Toyota,, Honda  Accord "), ["Toyota", "lexus", "Honda Accord"]);
  assert.equal(parseBrands(Array.from({ length: 30 }, (_, i) => `B${i}`).join(",")).length, 20);
});

test("place reads area, state", () => {
  assert.equal(providerPlace({ area: "Ikeja", state: "Lagos" }), "Ikeja, Lagos");
  assert.equal(providerPlace({ area: "Wuse", state: "FCT" }), "Wuse, Abuja");
});
