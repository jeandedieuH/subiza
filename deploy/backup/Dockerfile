# Backup sidecar — build context MUST be the monorepo root.
#
# Uses the same pgvector base as the database image so pg_dump's major version
# always matches the server (pg_dump cannot dump a newer server). The image
# shares most layers with subiza-db on the host, so it costs almost nothing.
FROM pgvector/pgvector:pg19

RUN apt-get update \
  && apt-get install -y --no-install-recommends awscli ca-certificates \
  && rm -rf /var/lib/apt/lists/*

COPY deploy/backup/pg-dump-s3.sh /usr/local/bin/pg-dump-s3.sh
COPY deploy/backup/backup-loop.sh /usr/local/bin/backup-loop.sh
RUN chmod +x /usr/local/bin/pg-dump-s3.sh /usr/local/bin/backup-loop.sh

# Runs as root inside the container — no network exposure, no volumes beyond
# nothing at all; the only secrets it sees are the ones it needs.
CMD ["/usr/local/bin/backup-loop.sh"]
