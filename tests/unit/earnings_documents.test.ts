import { test } from "node:test";
import assert from "node:assert/strict";
import { summarizeEarnings, formatRupees } from "../../lib/earnings";
import { isValidAadhaar, maskAadhaar, aadhaarLast4, verhoeffCheckDigit, checkUpload, sniffType, MAX_UPLOAD_BYTES } from "../../lib/documents";

test("earnings count only COMPLETED duties; in-progress shown separately; others ignored", () => {
  const s = summarizeEarnings([
    { status: "COMPLETED", driverAmountPaise: 150000 }, { status: "COMPLETED", driverAmountPaise: 50050 },
    { status: "ACCEPTED", driverAmountPaise: 90000 }, { status: "PICKUP_CONFIRMED", driverAmountPaise: 10000 },
    { status: "CANCELLED", driverAmountPaise: 70000 }, { status: "OPEN", driverAmountPaise: 30000 },
  ]);
  assert.deepEqual(s, { completedCount: 2, totalPaise: 200050, inProgressPaise: 100000 });
});
test("earnings reject corrupt amounts instead of guessing", () => {
  assert.throws(() => summarizeEarnings([{ status: "COMPLETED", driverAmountPaise: 10.5 }]));
  assert.throws(() => summarizeEarnings([{ status: "COMPLETED", driverAmountPaise: -1 }]));
  assert.deepEqual(summarizeEarnings([]), { completedCount: 0, totalPaise: 0, inProgressPaise: 0 });
});
test("formatRupees", () => { assert.equal(formatRupees(180050), "₹1,800.50"); assert.equal(formatRupees(200000), "₹2,000"); });

const make = (body: string) => body + verhoeffCheckDigit(body);
test("Aadhaar: valid checksum accepted (spaces/hyphens ok); wrong digit, wrong length, leading 0/1 rejected", () => {
  const ok = make("23456789012"); assert.equal(ok.length, 12); assert.ok(isValidAadhaar(ok));
  assert.ok(isValidAadhaar(`${ok.slice(0, 4)} ${ok.slice(4, 8)}-${ok.slice(8)}`));
  const flipped = ok.slice(0, 5) + String((Number(ok[5]) + 1) % 10) + ok.slice(6); assert.ok(!isValidAadhaar(flipped));
  assert.ok(!isValidAadhaar(ok.slice(0, 11))); assert.ok(!isValidAadhaar(make("12345678901"))); assert.ok(!isValidAadhaar(make("02345678901")));
  assert.ok(!isValidAadhaar("abcdefghijkl"));
});
test("Aadhaar masking exposes only the last 4 digits", () => {
  const n = make("23456789012"); assert.equal(maskAadhaar(n), `XXXX XXXX ${n.slice(-4)}`); assert.equal(aadhaarLast4(n), n.slice(-4));
  assert.ok(!maskAadhaar(n).includes(n.slice(0, 8)));
});
const JPG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2]), PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0]), PDF = new TextEncoder().encode("%PDF-1.7 x");
test("uploads are identified by content, not by claimed type", () => {
  assert.equal(sniffType(JPG), "image/jpeg"); assert.equal(sniffType(PNG), "image/png"); assert.equal(sniffType(PDF), "application/pdf");
  assert.equal(sniffType(new TextEncoder().encode("<script>alert(1)</script>")), null);
});
test("upload rules: empty, oversize, wrong type, selfie must be an image, licence may be PDF", () => {
  assert.deepEqual(checkUpload(new Uint8Array(), "selfie"), { ok: false, error: "EMPTY" });
  assert.deepEqual(checkUpload(new Uint8Array(MAX_UPLOAD_BYTES + 1).fill(0xff), "licence"), { ok: false, error: "TOO_LARGE" });
  assert.deepEqual(checkUpload(new TextEncoder().encode("hello world"), "licence"), { ok: false, error: "BAD_TYPE" });
  assert.deepEqual(checkUpload(PDF, "selfie"), { ok: false, error: "BAD_TYPE" });
  assert.deepEqual(checkUpload(PDF, "licence"), { ok: true, type: "application/pdf" }); assert.deepEqual(checkUpload(JPG, "selfie"), { ok: true, type: "image/jpeg" });
});
