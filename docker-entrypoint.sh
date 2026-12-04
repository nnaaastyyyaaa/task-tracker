#!/bin/sh
set -e

echo "SIMULATED START FAILURE (blue-green audit)" >&2
exit 1

npx prisma migrate deploy

exec node src/server.js