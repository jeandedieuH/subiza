#!/bin/sh
# Backup scheduler loop — simpler and more env-safe than cron inside a container.
#
# Runs pg-dump-s3.sh once at container start (so every redeploy captures a
# pre-migration snapshot for free), then repeats every BACKUP_INTERVAL_SECONDS
# (default 24h). A failed backup is logged but never crash-loops the container,
# because a restarting backup container is worse than one missed snapshot.
set -u

INTERVAL="${BACKUP_INTERVAL_SECONDS:-86400}"

echo "[backup-loop] starting; interval=${INTERVAL}s"
while true; do
  if /usr/local/bin/pg-dump-s3.sh; then
    echo "[backup-loop] snapshot complete"
  else
    echo "[backup-loop] ERROR: backup failed — check S3 credentials and database connectivity" >&2
  fi
  sleep "$INTERVAL"
done
