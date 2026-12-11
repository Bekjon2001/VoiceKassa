#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"

wait_healthy() {
  for i in $(seq 1 30); do
    cid=$(docker compose ps -q api)
    status=$(docker inspect -f '{{.State.Health.Status}}' "$cid" 2>/dev/null || echo none)
    [ "$status" = "healthy" ] && return 0
    sleep 5
  done
  return 1
}

OLD=$(git rev-parse HEAD)
git pull --ff-only
NEW=$(git rev-parse HEAD)

if [ "$OLD" = "$NEW" ]; then
  echo "Yangilanish yo'q."
  exit 0
fi

echo "Yangi versiya quriladi: $NEW"
docker compose up -d --build api

if wait_healthy; then
  echo "TAYYOR: $NEW ishlayapti."
else
  echo "XATO: yangi versiya ishlamadi. Eskisiga qaytilmoqda: $OLD"
  git reset --hard "$OLD"
  docker compose up -d --build api
  if wait_healthy; then
    echo "Eski versiya qayta ishga tushdi."
  else
    echo "Eskisi ham ishlamadi. Loglarni ko'ring: docker compose logs api --tail 50"
  fi
  exit 1
fi
