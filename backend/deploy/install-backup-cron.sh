#!/bin/sh
# Turns on the daily backup (deploy/backup.sh) at 21:30 server time (UTC), which is 3 AM in India.
# Safe to run again: it replaces its own line and leaves other cron jobs alone. Then runs one backup
# straight away so you can see it works.
set -eu
SCRIPT="$(cd "$(dirname "$0")" && pwd)/backup.sh"
LINE="30 21 * * * sh $SCRIPT >> /var/log/nomnomtails-backup.log 2>&1"
( crontab -l 2>/dev/null | grep -v 'deploy/backup.sh' || true; echo "$LINE" ) | crontab -
echo "Daily backup turned on:"
crontab -l | grep 'deploy/backup.sh'
sh "$SCRIPT"
ls -lh /root/backups/nomnomtails-in | tail -4
