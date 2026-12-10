#!/bin/sh
# M7 backup recipe: nightly pg_dump → gzip → S3-compatible object storage.
#
# Install as a cron job on the database host (or run as a sidecar):
#   0 3 * * * /opt/subiza/pg-dump-s3.sh >> /var/log/subiza-backup.log 2>&1
#
# Required environment:
#   DATABASE_ADMIN_URL   postgres://user:pass@host:5432/subiza
#   S3_ENDPOINT          https://s3.amazonaws.com (or R2/MinIO/Tigris endpoint)
#   S3_BUCKET            subiza-backups
#   AWS_ACCESS_KEY_ID / AWS_SECRET_ACCESS_KEY  (standard aws-cli credential chain)
#
# Restore procedure:
#   1. aws s3 cp s3://$S3_BUCKET/subiza/<file>.dump.gz . && gunzip <file>.dump.gz
#   2. bunx subiza db restore --file <file>.dump --yes   (or pg_restore directly)
set -eu

: "${DATABASE_ADMIN_URL:?required}"
: "${S3_BUCKET:?required}"
# Compose cannot validate profile-scoped variables before startup, so fail here
# with explicit messages when the opt-in backup profile is actually used.
: "${AWS_ACCESS_KEY_ID:?required}"
: "${AWS_SECRET_ACCESS_KEY:?required}"

STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
TMPDIR="$(mktemp -d)"
DUMP_GZ="$TMPDIR/subiza-$STAMP.dump.gz"
RETENTION_DAYS="${RETENTION_DAYS:-30}"

cleanup() {
  unset PGPASSWORD
  rm -rf "$TMPDIR"
}
trap cleanup EXIT

# Extract credentials from DATABASE_ADMIN_URL so passwords never appear in `ps` argv.
PGPASSWORD_EXTRACTED="$(printf '%s' "$DATABASE_ADMIN_URL" | sed -n 's|^[a-zA-Z0-9+.-]*://[^:/@]*:\([^@]*\)@.*|\1|p')"
CLEAN_DB_URL="$(printf '%s' "$DATABASE_ADMIN_URL" | sed -E 's|^([a-zA-Z0-9+.-]*://[^:/@]*):[^@]*@|\1@|')"
if [ -n "$PGPASSWORD_EXTRACTED" ]; then
  export PGPASSWORD="$PGPASSWORD_EXTRACTED"
fi

echo "[$STAMP] starting backup"
pg_dump --format=custom --compress=0 --no-owner "$CLEAN_DB_URL" | gzip -9 > "$DUMP_GZ"

S3_PREFIX="${S3_PREFIX:-subiza}"
aws s3 cp "$DUMP_GZ" "s3://$S3_BUCKET/$S3_PREFIX/subiza-$STAMP.dump.gz" \
  ${S3_ENDPOINT:+--endpoint-url "$S3_ENDPOINT"} --only-show-errors

# Age-based pruning keeps the bucket bounded without external lifecycle tooling.
CUTOFF="$(date -u -d "-$RETENTION_DAYS days" +%Y%m%d 2>/dev/null || date -u -v-"${RETENTION_DAYS}"d +%Y%m%d)"
aws s3 ls "s3://$S3_BUCKET/$S3_PREFIX/" ${S3_ENDPOINT:+--endpoint-url "$S3_ENDPOINT"} \
  | awk '{print $4}' | grep '^subiza-.*\.dump\.gz$' | while read -r key; do
    day="$(echo "$key" | sed -n 's/^subiza-\([0-9T]*\)Z\.dump\.gz$/\1/p' | cut -c1-8)"
    if [ -n "$day" ] && [ "$day" -lt "$CUTOFF" ]; then
      aws s3 rm "s3://$S3_BUCKET/$S3_PREFIX/$key" ${S3_ENDPOINT:+--endpoint-url "$S3_ENDPOINT"} --only-show-errors
      echo "pruned $key"
    fi
  done

echo "[$(date -u +%Y%m%dT%H%M%SZ)] backup complete: subiza-$STAMP.dump.gz"
