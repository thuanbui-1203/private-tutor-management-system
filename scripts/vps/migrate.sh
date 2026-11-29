#!/usr/bin/env bash
# Apply Prisma migrations of every service on the VPS (docs/06-trien-khai-vps.md).
# PostgreSQL publishes no port in production, so migrations run inside the Docker network
# from each service's `build` stage image (it has the Prisma CLI and prisma/migrations).
# Run from the repo root after the stack is up:  bash scripts/vps/migrate.sh
set -euo pipefail
cd "$(dirname "$0")/../.."
# Read one KEY=value from .env without sourcing it (values may hold spaces or quotes).
envval() { grep -E "^$1=" .env | tail -1 | cut -d= -f2- | sed -e 's/^"//' -e 's/"$//'; }

NETWORK="tms_tms-net"
declare -A URLS=(
  [identity-service]="$(envval IDENTITY_DB_URL)"
  [student-service]="$(envval STUDENT_DB_URL)"
  [class-service]="$(envval CLASS_DB_URL)"
  [schedule-service]="$(envval SCHEDULE_DB_URL)"
  [billing-service]="$(envval BILLING_DB_URL)"
  [audit-service]="$(envval AUDIT_DB_URL)"
  [tutor-service]="$(envval TUTOR_DB_URL)"
  [academic-service]="$(envval ACADEMIC_DB_URL)"
)

for svc in "${!URLS[@]}"; do
  echo "== $svc"
  docker build -q --target build -f "backend/$svc/Dockerfile" -t "tms-$svc-build" . >/dev/null
  docker run --rm --network "$NETWORK" -e DATABASE_URL="${URLS[$svc]}" "tms-$svc-build" \
    pnpm --filter "@tms/$svc" migrate:deploy
  # Each build-stage image is about 3.3 GB: keeping all eight filled the 38 GB disk on
  # 2026-11-29 in the middle of a deploy. Remove it as soon as it has done its job.
  docker rmi -f "tms-$svc-build" >/dev/null
done
echo "All migrations applied."
# The build stages leave gigabytes of build cache behind: free it (docs/06 §10).
bash scripts/vps/cleanup.sh
