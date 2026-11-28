#!/bin/sh
# Daily database backup, keeps 14 days. Install with:
#   crontab -e   ->   30 2 * * * /root/nomnomtails-in/backend/deploy/backup.sh
set -eu
cd "$(dirname "$0")/.."
mkdir -p /root/backups/nomnomtails-in
docker compose exec -T db pg_dump -U nomnom -Fc nomnom > "/root/backups/nomnomtails-in/nomnom-$(date +%Y%m%d-%H%M).dump"
find /root/backups/nomnomtails-in -name '*.dump' -mtime +14 -delete
