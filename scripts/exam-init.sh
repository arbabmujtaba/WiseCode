#!/usr/bin/env bash
# One-time setup for the exam stack: creates .env.exam and judge0/judge0.conf with random secrets.
# Safe to re-run: existing files are never overwritten.
set -euo pipefail
cd "$(dirname "$0")/.."

rand_hex() { openssl rand -hex "$1"; }

# Best guess at this machine's LAN address (the one used for the default route).
detect_ip() {
  ip -4 route get 1.1.1.1 2>/dev/null | awk '{for (i = 1; i < NF; i++) if ($i == "src") { print $(i + 1); exit }}' ||
    hostname -I 2>/dev/null | awk '{print $1}'
}

token="$(rand_hex 24)"

if [[ -f judge0/judge0.conf ]]; then
  echo "judge0/judge0.conf already exists, keeping it."
  token="$(sed -n 's/^AUTHN_TOKEN=//p' judge0/judge0.conf)"
else
  sed -e "s/__JUDGE0_AUTH_TOKEN__/${token}/" \
      -e "s/__JUDGE0_REDIS_PASSWORD__/$(rand_hex 24)/" \
      -e "s/__JUDGE0_POSTGRES_PASSWORD__/$(rand_hex 24)/" \
      -e "s/__JUDGE0_SECRET_KEY_BASE__/$(rand_hex 64)/" \
      judge0/judge0.conf.example > judge0/judge0.conf
  chmod 600 judge0/judge0.conf
  echo "Created judge0/judge0.conf"
fi

if [[ -f .env.exam ]]; then
  echo ".env.exam already exists, keeping it."
else
  lan_ip="$(detect_ip || true)"
  url="http://${lan_ip:-<host-ip>}"
  sed -e "s/__JWT_KEY__/$(rand_hex 32)/" \
      -e "s/__JUDGE0_AUTH_TOKEN__/${token}/" \
      -e "s#__EXAM_PUBLIC_URLS__#${url}#" \
      .env.exam.example > .env.exam
  chmod 600 .env.exam
  echo "Created .env.exam (student URL: ${url}). Review EXAM_ALLOWED_CIDRS and EXAM_PUBLIC_URLS before the exam."
fi

if [[ "$(stat -fc %T /sys/fs/cgroup 2>/dev/null)" == "cgroup2fs" ]]; then
  echo
  echo "WARNING: this machine uses cgroup v2. Judge0 1.13.1 needs cgroup v1."
  echo "         See 'Judge0 and cgroup v2' in docs/exam-setup.md before starting the stack."
fi
if [[ "$(uname -m)" != "x86_64" ]]; then
  echo
  echo "WARNING: Judge0 images are x86_64 only; this machine is $(uname -m)."
fi
