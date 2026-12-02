-- DB-level guarantee: a Captain can hold at most ONE active assignment at a time.
--
-- "Active assignment" = Booking.status = 'ACCEPTED'. Booking.status is the compatibility projection of Booking.flowState,
-- and every in-flight Captain state (ACCEPTED, ARRIVING, ARRIVED, WAITING, IN_PROGRESS, RETURNING) projects to 'ACCEPTED'
-- (see legacyStatusOf in lib/dutyFlow.ts). REQUESTED/DISPATCHING/OFFERED project to 'REQUESTED' and COMPLETED/CANCELLED/EXPIRED
-- keep their own value, so historical rows are never affected. This is exactly the rule the application already enforces
-- ("BUSY" check in PATCH /api/bookings/[id] accept, and the active-duty filter in the dispatch worker).
--
-- Application-level advisory locks (pg_advisory_xact_lock) are KEPT; this index is the backstop that still holds if
-- an application path is ever missed or a lock key collides.
--
-- SAFETY: this migration NEVER deletes or edits bookings. If existing data already violates the rule it ABORTS with a clear
-- message (the whole migration is rolled back; nothing is changed) so an operator can resolve the conflicts deliberately.
-- To list conflicts yourself before deploying, run:
--   SELECT "captainId", count(*), array_agg("id" ORDER BY "acceptedAt") FROM "Booking"
--   WHERE "captainId" IS NOT NULL AND "status" = 'ACCEPTED' GROUP BY "captainId" HAVING count(*) > 1;

DO $$
DECLARE
  conflicting_captains integer;
  sample_ids text;
BEGIN
  SELECT count(*), string_agg(c."captainId", ', ')
    INTO conflicting_captains, sample_ids
  FROM (
    SELECT "captainId"
    FROM "Booking"
    WHERE "captainId" IS NOT NULL AND "status" = 'ACCEPTED'
    GROUP BY "captainId"
    HAVING count(*) > 1
    ORDER BY "captainId"
    LIMIT 20
  ) AS c;

  IF conflicting_captains > 0 THEN
    RAISE EXCEPTION 'Migration aborted: % Captain(s) (showing up to 20: %) already hold more than one active (status ACCEPTED) booking. No data was changed. Resolve these bookings manually (cancel, complete or reassign) and re-run the migration.',
      conflicting_captains, sample_ids;
  END IF;
END
$$;

CREATE UNIQUE INDEX "Booking_one_active_assignment_per_captain_key"
  ON "Booking" ("captainId")
  WHERE "captainId" IS NOT NULL AND "status" = 'ACCEPTED';
