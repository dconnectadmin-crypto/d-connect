import { test } from "node:test";
import assert from "node:assert/strict";
import { safeNext } from "../../lib/safeNext";
import { mapsPointUrl, mapsDirectionsUrl } from "../../lib/maps";
import { STRINGS, tr, isLang, type Key } from "../../lib/i18n";

test("safeNext allows only same-site paths inside the user's own area", () => {
  assert.equal(safeNext("/rider/trips", "/rider"), "/rider/trips"); assert.equal(safeNext("/rider", "/rider"), "/rider");
  for (const bad of ["https://evil.com", "//evil.com", "/\\evil.com", "/admin", "/captain/x", "/riderx", "javascript:alert(1)", "/rider\n/x", "", null, undefined]) assert.equal(safeNext(bad as any, "/rider"), "/rider", String(bad));
});
test("maps links are encoded; invalid coordinates give null", () => {
  assert.equal(mapsPointUrl(11.0168, 76.9558), "https://www.google.com/maps/search/?api=1&query=11.0168,76.9558");
  assert.equal(mapsPointUrl(NaN, 1), null); assert.equal(mapsPointUrl(91, 0), null); assert.equal(mapsPointUrl(0, 181), null);
  const u = mapsDirectionsUrl("A & B", "Salem, TN"); assert.ok(u.includes("origin=A%20%26%20B") && u.includes("destination=Salem%2C%20TN"));
});
test("every UI string exists in English and Tamil; Tamil entries really contain Tamil letters", () => {
  const keys = Object.keys(STRINGS.en) as Key[];
  assert.deepEqual(Object.keys(STRINGS.ta).sort(), [...keys].sort());
  const notTranslated = new Set<Key>([]);
  for (const k of keys) {
    assert.ok(STRINGS.en[k].trim().length > 0 && STRINGS.ta[k].trim().length > 0, k);
    if (!notTranslated.has(k)) assert.match(STRINGS.ta[k], /[\u0B80-\u0BFF]/, `Tamil missing for ${k}`);
  }
  assert.equal(tr("ta", "logout"), "வெளியேறு"); assert.ok(isLang("ta") && isLang("en") && !isLang("fr"));
});
