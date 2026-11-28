#!/usr/bin/env bash
# Backs up the exam database (candidates, attempts, submissions, events, problems) to ./backups.
# Usage: ./scripts/exam-backup.sh            -> backups/wisecode_exam-<timestamp>.archive.gz
# Restore: docker compose --env-file .env.exam -f docker-compose.exam.yml exec -T mongo \
#            mongorestore --archive --gzip --drop < backups/<file>
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p backups
file="backups/wisecode_exam-$(date +%Y%m%d-%H%M%S).archive.gz"
docker compose --env-file .env.exam -f docker-compose.exam.yml exec -T mongo \
  mongodump --db wisecode_exam --archive --gzip > "$file"
echo "Backup written to $file ($(du -h "$file" | cut -f1))"
