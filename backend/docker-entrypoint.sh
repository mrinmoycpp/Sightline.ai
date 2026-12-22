#!/bin/sh
set -e
echo "[sightline-backend] applying Prisma migrations..."
npx prisma migrate deploy
if [ "${SEED_PLANS:-true}" = "true" ]; then
  echo "[sightline-backend] seeding plans..."
  npx tsx prisma/seed.ts
fi
exec node dist/server.js
