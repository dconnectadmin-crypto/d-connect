// HTTP integration tests. They require a running app + migrated/seeded PostgreSQL.
// Booking/dispatch tests additionally require a valid Google Maps server key and the dedicated OTP/cron secrets.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

const BASE = process.env.INTEGRATION_BASE_URL;
const ADMIN_EMAIL = process.env.SEED_ADMIN_EMAIL;
const ADMIN_PASSWORD = process.env.SEED_ADMIN_PASSWORD;
const GOOGLE_KEY = process.env.GOOGLE_MAPS_SERVER_KEY;
const CRON_SECRET = process.env.CRON_SECRET;
const OTP_HMAC_SECRET = process.env.OTP_HMAC_SECRET;
const OTP_ENCRYPTION_SECRET = process.env.OTP_ENCRYPTION_SECRET;
const authSkip = !BASE || !ADMIN_EMAIL || !ADMIN_PASSWORD ? "set INTEGRATION_BASE_URL, SEED_ADMIN_EMAIL and SEED_ADMIN_PASSWORD" : false;
const useMockDistance = Boolean(process.env.DCONNECT_MOCK_DISTANCE_KM);
const bookingSkip = authSkip || (!GOOGLE_KEY && !useMockDistance) || !CRON_SECRET || !OTP_HMAC_SECRET || !OTP_ENCRYPTION_SECRET
  ? "booking/dispatch integration needs Google Maps (or DCONNECT_MOCK_DISTANCE_KM), CRON_SECRET and both OTP secrets"
  : false;

class Client {
  cookie = "";
  async req(method: string, path: string, body?: unknown, extraHeaders: Record<string, string> = {}) {
    const res = await fetch(`${BASE}${path}`, {
      method,
      headers: { "content-type": "application/json", ...extraHeaders, ...(this.cookie ? { cookie: this.cookie } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
      redirect: "manual",
    });
    for (const c of res.headers.getSetCookie()) {
      const kv = c.split(";")[0] ?? "";
      if (kv.startsWith("dc_session=")) this.cookie = kv === "dc_session=" ? "" : kv;
    }
    const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    return { status: res.status, data };
  }
}

async function runDispatch() {
  const response = await fetch(`${BASE}/api/cron/dispatch`, { method: "POST", headers: { authorization: `Bearer ${CRON_SECRET}` } });
  assert.equal(response.status, 200, `dispatch worker failed: ${response.status}`);
  return response.json() as Promise<{ offersCreated: number }>;
}

async function findOffer(clients: Client[], bookingId: string): Promise<Client> {
  for (const client of clients) {
    const response = await client.req("GET", "/api/bookings");
    assert.equal(response.status, 200);
    const rows = response.data as unknown as { id: string; flowState: string }[];
    if (rows.some((row) => row.id === bookingId && row.flowState === "OFFERED")) return client;
  }
  throw new Error("Dispatch worker did not create a Captain offer.");
}

const run = `${process.env.DCONNECT_TEST_RUN_ID || Date.now().toString(36)}-${randomUUID().slice(0, 8)}`;
const createdBookingIds = new Set<string>();
const createdTestEmails = new Set<string>();
const pw = "Test-" + run + "-Aa1!";
const admin = new Client(), riderA = new Client(), riderB = new Client(), capX = new Client(), capY = new Client(), anon = new Client();
const ids: Record<string, string> = {};
const booking = {
  pickup: "Chennai Central Railway Station, Chennai, India",
  pickupArea: "Chennai",
  destination: "Marina Beach, Chennai, India",
  type: "ONE_WAY",
  category: "Mini",
  pickupLat: 13.0827,
  pickupLng: 80.2707,
  pickupAccuracyM: 20,
};

 test("unauthenticated API access is rejected", { skip: authSkip }, async () => {
  assert.equal((await anon.req("GET", "/api/bookings")).status, 401);
  assert.equal((await anon.req("GET", "/api/admin/users")).status, 401);
});

test("Admin signs in; wrong password is rejected", { skip: authSkip }, async () => {
  assert.equal((await new Client().req("POST", "/api/auth/login", { email: ADMIN_EMAIL, password: "wrong-password" })).status, 401);
  assert.equal((await admin.req("POST", "/api/auth/login", { email: ADMIN_EMAIL, password: ADMIN_PASSWORD })).status, 200);
});

test("Admin creates Captains and Riders; approves Captains for Chennai", { skip: authSkip }, async () => {
  for (const [key, client] of [["capX", capX], ["capY", capY]] as const) {
    const email = `${key}-${run}@test.local`;
    createdTestEmails.add(email);
    const created = await admin.req("POST", "/api/admin/users", { name: key, email, password: pw, role: "CAPTAIN" });
    assert.equal(created.status, 201); ids[key] = String(created.data.id);
    assert.equal((await admin.req("PATCH", `/api/admin/captains/${ids[key]}`, { approvalStatus: "APPROVED", serviceAreas: ["Chennai"] })).status, 200);
    assert.equal((await client.req("POST", "/api/auth/login", { email, password: pw })).status, 200);
  }
  for (const [key, client] of [["riderA", riderA], ["riderB", riderB]] as const) {
    const rEmail = `${key}-${run}@test.local`;
    createdTestEmails.add(rEmail);
    assert.equal((await client.req("POST", "/api/auth/register", { name: key, email: rEmail, password: pw })).status, 201);
  }
  assert.equal((await anon.req("POST", "/api/auth/register", { name: "x", email: "bad", password: "short" })).status, 400);
});

test("role boundaries and Captain GPS accuracy validation", { skip: authSkip }, async () => {
  assert.equal((await riderA.req("GET", "/api/admin/users")).status, 403);
  assert.equal((await capX.req("GET", "/api/admin/users")).status, 403);
  assert.equal((await capX.req("POST", "/api/bookings", booking)).status, 403);
  assert.equal((await riderA.req("PATCH", "/api/bookings/not-a-booking", { action: "accept" })).status, 403);
  assert.equal((await capX.req("POST", "/api/location", { lat: 13.0827, lng: 80.2707 })).status, 400);
  // GPS updates must not implicitly enable availability.
  assert.equal((await capX.req("POST", "/api/location", { lat: 13.0827, lng: 80.2707, accuracyM: 20 })).status, 409);
  for (const client of [capX, capY]) {
    assert.equal((await client.req("POST", "/api/location/online")).status, 200);
    assert.equal((await client.req("POST", "/api/location", { lat: 13.0827, lng: 80.2707, accuracyM: 20 })).status, 200);
  }
});

let firstBookingId = "";
let firstWinner: Client;
test("booking creation rejects missing GPS and creates with server route distance", { skip: bookingSkip }, async () => {
  assert.equal((await riderA.req("POST", "/api/bookings", { ...booking, category: "Rocket" })).status, 400);
  const noGps = { ...booking }; delete (noGps as Partial<typeof booking>).pickupLat;
  assert.equal((await riderA.req("POST", "/api/bookings", noGps)).status, 400);
  const created = await riderA.req("POST", "/api/bookings", booking);
  assert.equal(created.status, 201);
  assert.equal(created.data.status, "REQUESTED");
  assert.equal(created.data.flowState, "REQUESTED");
  assert.equal(typeof created.data.total, "number");
  firstBookingId = String(created.data.id);
  if (firstBookingId) createdBookingIds.add(firstBookingId);
});

test("Riders cannot see each other's bookings; dispatch offers exactly one Captain", { skip: bookingSkip }, async () => {
  const list = await riderB.req("GET", "/api/bookings");
  assert.equal(list.status, 200);
  assert.ok(!(list.data as unknown as { id: string }[]).some((row) => row.id === firstBookingId));
  await runDispatch();
  firstWinner = await findOffer([capX, capY], firstBookingId);
  const loser = firstWinner === capX ? capY : capX;
  const loserList = await loser.req("GET", "/api/bookings");
  assert.ok(!(loserList.data as unknown as { id: string }[]).some((row) => row.id === firstBookingId));
});

test("Captain acceptance is atomic; Rider sees only the assigned Captain", { skip: bookingSkip }, async () => {
  const [first, duplicate] = await Promise.all([
    firstWinner.req("PATCH", `/api/bookings/${firstBookingId}`, { action: "accept" }),
    firstWinner.req("PATCH", `/api/bookings/${firstBookingId}`, { action: "accept" }),
  ]);
  assert.deepEqual([first.status, duplicate.status].sort(), [200, 409]);
  const visible = await riderA.req("GET", "/api/location");
  assert.equal(visible.status, 200);
  assert.equal((Array.isArray(visible.data) ? visible.data.length : -1), 1);
});

test("OTP is verified at trip start; one-way trip follows ARRIVING → ARRIVED → IN_PROGRESS → COMPLETED", { skip: bookingSkip }, async () => {
  const otpResponse = await riderA.req("GET", `/api/bookings/${firstBookingId}/otp`);
  assert.equal(otpResponse.status, 200);
  const otp = String(otpResponse.data.otp);
  assert.match(otp, /^\d{4}$/);
  assert.equal((await firstWinner.req("PATCH", `/api/bookings/${firstBookingId}`, { action: "startArriving" })).status, 200);
  assert.equal((await firstWinner.req("PATCH", `/api/bookings/${firstBookingId}`, { action: "arrive" })).status, 200);
  assert.equal((await riderA.req("PATCH", `/api/bookings/${firstBookingId}`, { action: "cancel", reason: "PLAN_CHANGED_OR_DELAY" })).status, 409);
  const wrongOtp = otp === "0000" ? "0001" : "0000";
  assert.equal((await firstWinner.req("PATCH", `/api/bookings/${firstBookingId}`, { action: "startTrip", otp: wrongOtp })).status, 422);
  assert.equal((await firstWinner.req("PATCH", `/api/bookings/${firstBookingId}`, { action: "startTrip", otp })).status, 200);
  assert.equal((await firstWinner.req("PATCH", `/api/bookings/${firstBookingId}`, { action: "complete" })).status, 200);
  const list = await riderA.req("GET", "/api/bookings");
  const completed = (list.data as unknown as { id: string; status: string; flowState: string }[]).find((row) => row.id === firstBookingId);
  assert.equal(completed?.status, "COMPLETED");
  assert.equal(completed?.flowState, "COMPLETED");
});

test("Go Offline blocks late GPS updates from restoring availability", { skip: authSkip }, async () => {
  assert.equal((await capY.req("DELETE", "/api/location/online")).status, 200);
  assert.equal((await capY.req("POST", "/api/location", { lat: 13.0827, lng: 80.2707, accuracyM: 20 })).status, 409);
  assert.equal((await capY.req("POST", "/api/location/online")).status, 200);
  assert.equal((await capY.req("POST", "/api/location", { lat: 13.0827, lng: 80.2707, accuracyM: 20 })).status, 200);
});

test("Rider can cancel after Captain acceptance; Admin can reassign and complete", { skip: bookingSkip }, async () => {
  const cancelBooking = await riderA.req("POST", "/api/bookings", booking);
  assert.equal(cancelBooking.status, 201);
  const cancelId = String(cancelBooking.data.id);
  if (cancelId) createdBookingIds.add(cancelId);
  await runDispatch();
  const cancelCaptain = await findOffer([capX, capY], cancelId);
  assert.equal((await cancelCaptain.req("PATCH", `/api/bookings/${cancelId}`, { action: "accept" })).status, 200);
  assert.equal((await riderA.req("PATCH", `/api/bookings/${cancelId}`, { action: "cancel", reason: "PLAN_CHANGED_OR_DELAY" })).status, 200);

  const adminBooking = await riderA.req("POST", "/api/bookings", booking);
  assert.equal(adminBooking.status, 201);
  const adminId = String(adminBooking.data.id);
  if (adminId) createdBookingIds.add(adminId);
  await runDispatch();
  const originalCaptain = await findOffer([capX, capY], adminId);
  assert.equal((await originalCaptain.req("PATCH", `/api/bookings/${adminId}`, { action: "accept" })).status, 200);
  assert.equal((await admin.req("PATCH", `/api/bookings/${adminId}`, { action: "reassign" })).status, 200);
  await runDispatch();
  const replacementCaptain = await findOffer([capX, capY], adminId);
  assert.notEqual(replacementCaptain, originalCaptain);
  assert.equal((await replacementCaptain.req("PATCH", `/api/bookings/${adminId}`, { action: "accept" })).status, 200);
  assert.equal((await admin.req("PATCH", `/api/bookings/${adminId}`, { action: "adminComplete" })).status, 200);
  const audit = await admin.req("GET", `/api/admin/bookings/${adminId}/audit`);
  assert.equal(audit.status, 200);
  assert.ok((Array.isArray(audit.data) ? audit.data.length : -1) >= 4);
});

test("disabled accounts lose access immediately and cannot log in", { skip: authSkip }, async () => {
  assert.equal((await admin.req("PATCH", `/api/admin/users/${ids.capY}`, { active: false })).status, 200);
  assert.equal((await capY.req("GET", "/api/bookings")).status, 401);
  assert.equal((await new Client().req("POST", "/api/auth/login", { email: `capY-${run}@test.local`, password: pw })).status, 401);
});

test("logout invalidates the browser session", { skip: authSkip }, async () => {
  assert.equal((await riderB.req("POST", "/api/auth/logout")).status, 200);
  assert.equal((await riderB.req("GET", "/api/bookings")).status, 401);
});

after(async () => {
  const dbUrl = process.env.DCONNECT_TEST_DATABASE_URL || process.env.DATABASE_URL || "";
  if (!dbUrl || !/(test|ci)/i.test(dbUrl)) return;
  const targetEmails = Array.from(createdTestEmails).filter((e) => e !== ADMIN_EMAIL && e.endsWith("@test.local"));
  const targetBookingIds = Array.from(createdBookingIds);
  if (targetEmails.length === 0 && targetBookingIds.length === 0) return;
  try {
    const { PrismaClient } = await import("@prisma/client");
    const prisma = new PrismaClient({ datasourceUrl: dbUrl });
    try {
      await prisma.booking.deleteMany({
        where: {
          OR: [
            ...(targetBookingIds.length ? [{ id: { in: targetBookingIds } }] : []),
            ...(targetEmails.length ? [{ rider: { email: { in: targetEmails } } }] : []),
          ],
        },
      });
      if (targetEmails.length > 0) {
        await prisma.user.deleteMany({
          where: { email: { in: targetEmails } },
        });
      }
    } finally {
      await prisma.$disconnect();
    }
  } catch (err) {
    console.error("Scoped test cleanup warning:", err);
  }
});
