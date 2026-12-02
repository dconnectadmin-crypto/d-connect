// DATABASE-LEVEL concurrency, constraint and rollback tests. They run ONLY against a disposable PostgreSQL that has had
// `prisma migrate deploy` applied, and are skipped otherwise (skipped is NOT passed).
//
//   DCONNECT_TEST_DATABASE_URL=postgresql://user:pass@localhost:5432/dconnect_ci npm run test:db
//
// Safety: the database name must contain "test" or "ci", and this variable is deliberately NOT DATABASE_URL so a
// production URL in the environment can never be used by accident. Every row created here is removed afterwards.
import { test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import type { Prisma, PrismaClient } from "@prisma/client";

const URL_ = process.env.DCONNECT_TEST_DATABASE_URL;
const dbName = (() => { try { return new URL(URL_ ?? "").pathname.replace(/^\//, ""); } catch { return ""; } })();
const skip: string | false = !URL_ ? "set DCONNECT_TEST_DATABASE_URL to a disposable, migrated PostgreSQL database"
  : !/(test|ci)/i.test(dbName) ? `refusing to run: database name "${dbName}" must contain "test" or "ci"` : false;

const isUniqueViolation = (e: unknown) => (e as { code?: string } | null)?.code === "P2002";
const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

async function withDb(run: (db: PrismaClient, tag: string) => Promise<void>) {
  const { PrismaClient: Client } = await import("@prisma/client");
  const db = new Client({ datasourceUrl: URL_ });
  const tag = `t${randomBytes(5).toString("hex")}`;
  try { await run(db, tag); }
  finally {
    await db.booking.deleteMany({ where: { rider: { email: { startsWith: tag } } } });
    await db.user.deleteMany({ where: { email: { startsWith: tag } } });
    await db.$disconnect();
  }
}
async function makeUser(db: PrismaClient, tag: string, role: "RIDER" | "CAPTAIN", n: number) {
  return db.user.create({ data: { name: `${tag}-${role}-${n}`, email: `${tag}-${role.toLowerCase()}-${n}@test.local`, passwordHash: "x", role } });
}
function bookingData(riderId: string, extra: Partial<Prisma.BookingUncheckedCreateInput> = {}): Prisma.BookingUncheckedCreateInput {
  return { riderId, pickup: "A pickup", destination: "B destination", type: "ONE_WAY", category: "Sedan", distanceKm: 10, total: 500, ...extra };
}

test("schema: the partial unique index exists with the exact predicate", { skip }, async () => {
  await withDb(async (db) => {
    const rows = await db.$queryRaw<{ indexdef: string }[]>`SELECT indexdef FROM pg_indexes WHERE schemaname = current_schema() AND indexname = 'Booking_one_active_assignment_per_captain_key'`;
    assert.equal(rows.length, 1, "run `prisma migrate deploy` first");
    assert.match(rows[0]!.indexdef, /UNIQUE/);
    assert.match(rows[0]!.indexdef, /"captainId" IS NOT NULL/);
    assert.match(rows[0]!.indexdef, /status = 'ACCEPTED'/);
  });
});

test("one Captain cannot hold two active assignments, even when two writers race", { skip }, async () => {
  await withDb(async (db, tag) => {
    const rider = await makeUser(db, tag, "RIDER", 1); const captain = await makeUser(db, tag, "CAPTAIN", 1);
    const results = await Promise.allSettled([1, 2, 3, 4].map(() => db.booking.create({ data: bookingData(rider.id, { captainId: captain.id, status: "ACCEPTED", flowState: "ACCEPTED" }) })));
    assert.equal(results.filter((r) => r.status === "fulfilled").length, 1, "exactly one active assignment may be created");
    for (const r of results) if (r.status === "rejected") assert.ok(isUniqueViolation(r.reason), "losers must fail with a unique violation (P2002)");
  });
});

test("history is unaffected: many COMPLETED/CANCELLED/EXPIRED bookings for one Captain, and a new assignment after completion", { skip }, async () => {
  await withDb(async (db, tag) => {
    const rider = await makeUser(db, tag, "RIDER", 1); const captain = await makeUser(db, tag, "CAPTAIN", 1);
    for (const [status, flowState] of [["COMPLETED", "COMPLETED"], ["COMPLETED", "COMPLETED"], ["CANCELLED", "CANCELLED"], ["EXPIRED", "EXPIRED"]] as const) {
      await db.booking.create({ data: bookingData(rider.id, { captainId: captain.id, status, flowState }) });
    }
    const active = await db.booking.create({ data: bookingData(rider.id, { captainId: captain.id, status: "ACCEPTED", flowState: "ACCEPTED" }) });
    await assert.rejects(async () => { await db.booking.create({ data: bookingData(rider.id, { captainId: captain.id, status: "ACCEPTED", flowState: "ARRIVING" }) }); });
    await db.booking.update({ where: { id: active.id }, data: { status: "COMPLETED", flowState: "COMPLETED" } });
    await db.booking.create({ data: bookingData(rider.id, { captainId: captain.id, status: "ACCEPTED", flowState: "ACCEPTED" }) });
    // Reassignment frees the slot in the same UPDATE (captain cleared, status back to REQUESTED).
    const second = await db.booking.findFirstOrThrow({ where: { captainId: captain.id, status: "ACCEPTED" } });
    await db.booking.update({ where: { id: second.id }, data: { captainId: null, status: "REQUESTED", flowState: "DISPATCHING" } });
    await db.booking.create({ data: bookingData(rider.id, { captainId: captain.id, status: "ACCEPTED", flowState: "ACCEPTED" }) });
  });
});

test("double accept: of N simultaneous compare-and-set accepts on one OFFERED booking exactly one wins", { skip }, async () => {
  await withDb(async (db, tag) => {
    const rider = await makeUser(db, tag, "RIDER", 1);
    const captains = await Promise.all([1, 2, 3, 4, 5].map((n) => makeUser(db, tag, "CAPTAIN", n)));
    const booking = await db.booking.create({ data: bookingData(rider.id, { flowState: "OFFERED" }) });
    const outcomes = await Promise.allSettled(captains.map((c) => db.booking.updateMany({ where: { id: booking.id, status: "REQUESTED", flowState: "OFFERED", captainId: null }, data: { status: "ACCEPTED", flowState: "ACCEPTED", captainId: c.id } })));
    const wins = outcomes.filter((o) => o.status === "fulfilled" && o.value.count === 1).length;
    assert.equal(wins, 1);
    const after = await db.booking.findUniqueOrThrow({ where: { id: booking.id } });
    assert.equal(after.flowState, "ACCEPTED");
    assert.ok(captains.some((c) => c.id === after.captainId));
  });
});

test("duplicate offer: (bookingId, captainId) is unique under concurrent creation", { skip }, async () => {
  await withDb(async (db, tag) => {
    const rider = await makeUser(db, tag, "RIDER", 1); const captain = await makeUser(db, tag, "CAPTAIN", 1);
    const booking = await db.booking.create({ data: bookingData(rider.id) });
    const expiresAt = new Date(Date.now() + 25_000);
    const results = await Promise.allSettled([1, 2, 3, 4].map(() => db.dispatchOffer.create({ data: { bookingId: booking.id, captainId: captain.id, radiusKm: 10, expiresAt } })));
    assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
    for (const r of results) if (r.status === "rejected") assert.ok(isUniqueViolation(r.reason));
    assert.equal(await db.dispatchOffer.count({ where: { bookingId: booking.id } }), 1);
  });
});

test("offer expiry vs accept: an expired offer can never be accepted and an accepted offer is never expired afterwards", { skip }, async () => {
  await withDb(async (db, tag) => {
    const rider = await makeUser(db, tag, "RIDER", 1); const captain = await makeUser(db, tag, "CAPTAIN", 1);
    const booking = await db.booking.create({ data: bookingData(rider.id, { flowState: "OFFERED" }) });
    const offer = await db.dispatchOffer.create({ data: { bookingId: booking.id, captainId: captain.id, radiusKm: 10, expiresAt: new Date(Date.now() + 300) } });
    const accept = () => db.dispatchOffer.updateMany({ where: { id: offer.id, status: "OFFERED", expiresAt: { gt: new Date() } }, data: { status: "ACCEPTED", respondedAt: new Date() } });
    const expire = () => db.dispatchOffer.updateMany({ where: { id: offer.id, status: "OFFERED", expiresAt: { lte: new Date() } }, data: { status: "EXPIRED", respondedAt: new Date() } });
    assert.equal((await expire()).count, 0, "not yet expired");
    await sleep(450);
    const [a, e] = await Promise.all([accept(), expire()]);
    assert.equal(a.count, 0, "accept after expiry must fail");
    assert.equal(e.count, 1);
    assert.equal((await db.dispatchOffer.findUniqueOrThrow({ where: { id: offer.id } })).status, "EXPIRED");
  });
});

test("rollback: an interactive transaction that fails leaves no booking, audit row or idempotency record behind", { skip }, async () => {
  await withDb(async (db, tag) => {
    const rider = await makeUser(db, tag, "RIDER", 1);
    const key = `${tag}-key-0001`;
    await assert.rejects(async () => {
      await db.$transaction(async (tx) => {
        const b = await tx.booking.create({ data: bookingData(rider.id) });
        await tx.bookingAuditLog.create({ data: { bookingId: b.id, actorId: rider.id, actorRole: "RIDER", event: "create", toState: "REQUESTED" } });
        await tx.idempotencyRecord.create({ data: { userId: rider.id, route: "/api/bookings", key, expiresAt: new Date(Date.now() + 60_000) } });
        throw new Error("simulated failure after writes");
      });
    }, /simulated failure/);
    assert.equal(await db.booking.count({ where: { riderId: rider.id } }), 0);
    assert.equal(await db.idempotencyRecord.count({ where: { userId: rider.id } }), 0);
  });
});

test("idempotency: concurrent creations with the same key leave exactly one booking (loser rolls back completely)", { skip }, async () => {
  await withDb(async (db, tag) => {
    const rider = await makeUser(db, tag, "RIDER", 1);
    const key = `${tag}-key-0002`;
    const attempt = () => db.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${rider.id}))`;
      const b = await tx.booking.create({ data: bookingData(rider.id) });
      await tx.idempotencyRecord.create({ data: { userId: rider.id, route: "/api/bookings", key, expiresAt: new Date(Date.now() + 60_000) } });
      return b.id;
    });
    const results = await Promise.allSettled([attempt(), attempt(), attempt()]);
    assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
    assert.equal(await db.booking.count({ where: { riderId: rider.id } }), 1, "no orphan bookings from the failed attempts");
  });
});

test("advisory lock serializes read-modify-write (the pattern that protects OTP attempt counting)", { skip }, async () => {
  await withDb(async (db, tag) => {
    const rider = await makeUser(db, tag, "RIDER", 1);
    const booking = await db.booking.create({ data: bookingData(rider.id, { pickupOtpAttempts: 0 }) });
    const bump = () => db.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`dispatch-booking:${booking.id}`}))`;
      const row = await tx.booking.findUniqueOrThrow({ where: { id: booking.id }, select: { pickupOtpAttempts: true } });
      await sleep(30);
      await tx.booking.update({ where: { id: booking.id }, data: { pickupOtpAttempts: row.pickupOtpAttempts + 1 } });
    });
    await Promise.all(Array.from({ length: 8 }, bump));
    assert.equal((await db.booking.findUniqueOrThrow({ where: { id: booking.id } })).pickupOtpAttempts, 8, "no lost updates");
  });
});

test("migration preflight: refuses to build the index when conflicting data already exists, and changes nothing", { skip }, async () => {
  await withDb(async (db, tag) => {
    const rider = await makeUser(db, tag, "RIDER", 1); const captain = await makeUser(db, tag, "CAPTAIN", 1);
    await db.$executeRawUnsafe(`DROP INDEX "Booking_one_active_assignment_per_captain_key"`);
    try {
      await db.booking.create({ data: bookingData(rider.id, { captainId: captain.id, status: "ACCEPTED", flowState: "ACCEPTED" }) });
      await db.booking.create({ data: bookingData(rider.id, { captainId: captain.id, status: "ACCEPTED", flowState: "ARRIVING" }) });
      const { readFileSync } = await import("node:fs");
      const { join } = await import("node:path");
      const sql = readFileSync(join(process.cwd(), "prisma", "migrations", "202611280000_active_captain_assignment_unique", "migration.sql"), "utf8");
      // Prisma cannot send several statements in one raw call, so run the preflight DO block exactly as written in the migration file.
      const preflight = /DO\s*\$\$[\s\S]*?\$\$;/.exec(sql)?.[0];
      assert.ok(preflight, "preflight DO block must exist in the migration");
      await assert.rejects(async () => { await db.$executeRawUnsafe(preflight); }, /Migration aborted/);
      assert.equal(await db.booking.count({ where: { captainId: captain.id } }), 2, "no booking was modified or deleted");
    } finally {
      await db.booking.deleteMany({ where: { captainId: captain.id } });
      await db.$executeRawUnsafe(`CREATE UNIQUE INDEX IF NOT EXISTS "Booking_one_active_assignment_per_captain_key" ON "Booking" ("captainId") WHERE "captainId" IS NOT NULL AND "status" = 'ACCEPTED'`);
    }
  });
});
