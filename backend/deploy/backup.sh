#!/bin/sh
# Daily backup of the database and the uploaded photos, kept for 14 days in /root/backups/nomnomtails-in.
# Turn it on once with:   sh /root/nomnomtails-in/backend/deploy/install-backup-cron.sh
# Run it by hand any time: sh /root/nomnomtails-in/backend/deploy/backup.sh
# (Hostinger also keeps a weekly copy of the whole server, off this machine.)
set -eu
cd "$(dirname "$0")/.."
DEST=/root/backups/nomnomtails-in
KEEP_DAYS=14
STAMP=$(date +%Y%m%d-%H%M)
mkdir -p "$DEST"

# Database: write to a temporary name first so a failed run never leaves a half file that looks fine.
DB="$DEST/nomnom-$STAMP.dump"
docker compose exec -T db pg_dump -U nomnom -Fc nomnom > "$DB.part"
# A good dump has a readable table of contents and lists the orders table.
docker compose exec -T db pg_restore -l < "$DB.part" | grep -q 'TABLE public orders' || {
  echo "$(date) backup FAILED: database dump is not readable" >&2
  rm -f "$DB.part"
  exit 1
}
mv "$DB.part" "$DB"

# Photos (dish images uploaded in the admin).
PH="$DEST/uploads-$STAMP.tar.gz"
docker compose exec -T api tar czf - -C /data uploads > "$PH.part"
gzip -t "$PH.part"
mv "$PH.part" "$PH"

# Keep the last 14 days. Older files and leftovers from failed runs are removed.
find "$DEST" -maxdepth 1 \( -name 'nomnom-*.dump' -o -name 'uploads-*.tar.gz' \) -mtime +$KEEP_DAYS -delete
find "$DEST" -maxdepth 1 -name '*.part' -mmin +60 -delete

echo "$(date) backup OK: $(du -h "$DB" | cut -f1) database, $(du -h "$PH" | cut -f1) photos"
