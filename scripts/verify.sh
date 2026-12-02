#!/usr/bin/env bash
# Phase 0 verification (macOS/Linux/Git Bash). Needs Node 22+, Docker, network. Stops at the first failure.
set -euo pipefail
cd "$(dirname "$0")/.."
[ -f .env ] || { echo "Create .env first: cp .env.example .env (then set all required secrets, DATABASE_URL and provider keys)"; exit 1; }
set -a; . ./.env; set +a
[ -n "${DATABASE_URL:-}" ] || { echo "DATABASE_URL empty"; exit 1; }
check_secret() {
  local name="$1" value="${!1:-}"
  [ "${#value}" -ge 32 ] || { echo "$name must be set and contain 32+ characters"; exit 1; }
}
check_secret SESSION_SECRET
check_secret OTP_HMAC_SECRET
check_secret OTP_ENCRYPTION_SECRET
check_secret CRON_SECRET
[ "$SESSION_SECRET" != "$OTP_HMAC_SECRET" ] && [ "$SESSION_SECRET" != "$OTP_ENCRYPTION_SECRET" ] && [ "$SESSION_SECRET" != "$CRON_SECRET" ] && [ "$OTP_HMAC_SECRET" != "$OTP_ENCRYPTION_SECRET" ] && [ "$OTP_HMAC_SECRET" != "$CRON_SECRET" ] && [ "$OTP_ENCRYPTION_SECRET" != "$CRON_SECRET" ] || { echo "SESSION/OTP/CRON secrets must all be distinct"; exit 1; }
[ -n "${GOOGLE_MAPS_SERVER_KEY:-}" ] || { echo "GOOGLE_MAPS_SERVER_KEY is required for authoritative route distance"; exit 1; }
[ -n "${SEED_ADMIN_PASSWORD:-}" ] || { echo "SEED_ADMIN_PASSWORD must be set"; exit 1; }
[ "${#SEED_ADMIN_PASSWORD}" -ge 10 ] || { echo "SEED_ADMIN_PASSWORD must be 10+ chars"; exit 1; }
step() { echo; echo "=== $* ==="; }
step "node version";           node -e "if (parseInt(process.versions.node) < 22) { console.error('Node 22+ required'); process.exit(1) }"
step "npm install";            npm install
step "prisma validate";        npx prisma validate
step "prisma generate";        npx prisma generate
step "tsc --noEmit";           npx tsc --noEmit
step "eslint";                 npm run lint
step "unit tests";             npm run test:unit
step "start PostgreSQL";       docker compose up -d
echo "Waiting for PostgreSQL..."
for i in $(seq 1 30); do docker compose exec -T db pg_isready -U dconnect >/dev/null 2>&1 && break; [ "$i" = 30 ] && { echo "PostgreSQL not ready: docker compose logs db"; exit 1; }; sleep 2; done
step "prisma migrate deploy";  npx prisma migrate deploy
step "seed admin";             npm run db:seed
step "production build";       npm run build
step "integration tests"
npm run start & PID=$!
trap 'kill $PID 2>/dev/null || true' EXIT
for i in $(seq 1 30); do curl -fs http://localhost:3000/login >/dev/null 2>&1 && break; [ "$i" = 30 ] && { echo "server did not start"; exit 1; }; sleep 2; done
INTEGRATION_BASE_URL=http://localhost:3000 npm run test:integration
echo; echo "ALL CHECKS PASSED"
