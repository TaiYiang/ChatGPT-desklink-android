#!/bin/sh
# Run inside the uploaded relay directory. Do not log the relay secret.
set -eu
umask 077
cd "$(dirname "$0")"
fail() { printf '%s\n' "$*" >&2; exit 1; }
[ "$#" -le 2 ] || fail "Use sh deploy.sh relay.example.org [--check]"
mode=${2:-deploy}
case "$mode" in deploy|--check) ;; *) fail "Use sh deploy.sh relay.example.org [--check]" ;; esac
domain=${1:-}
case "$domain" in *[!a-z0-9.-]*) fail "Invalid DNS name." ;; esac
[ "${#domain}" -le 152 ] && ! printf '%s' "$domain" | grep -q '[^a-z0-9.-]' &&
  printf '%s\n' "$domain" | grep -Eq '^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}$' ||
  fail "Enter a lowercase public hostname without scheme, port, or path."
for file in Caddyfile compose.yaml server.mjs; do
  [ -f "$file" ] || fail "Missing $file"
done
for tool in openssl docker curl; do
  command -v "$tool" >/dev/null || fail "Missing $tool"
done
docker compose version >/dev/null || fail "Docker Compose plugin required."
unset DESKLINK_DOMAIN DESKLINK_RELAY_KEY DESKLINK_CONTAINER
[ ! -L .env ] || fail "Refusing a symlink for .env."
if [ ! -e .env ]; then
  key=$(openssl rand -hex 32)
  (set -C; printf 'DESKLINK_DOMAIN=%s\nDESKLINK_RELAY_KEY=%s\n' "$domain" "$key" > .env)
  unset key
fi
[ -f .env ] || fail "Invalid .env"
chmod 600 .env
[ "$(grep -c '^DESKLINK_DOMAIN=' .env)" -eq 1 ] && grep -Fxq "DESKLINK_DOMAIN=$domain" .env ||
  fail "The existing .env has a different domain. It was preserved."
[ "$(grep -c '^DESKLINK_RELAY_KEY=' .env)" -eq 1 ] &&
  grep -Eq '^DESKLINK_RELAY_KEY=[a-zA-Z0-9_-]{32,128}$' .env ||
  fail "Check the existing DESKLINK_RELAY_KEY in .env."
compose() { docker compose --env-file .env -f compose.yaml "$@"; }
compose config --quiet
if [ "$mode" = --check ]; then
  printf 'Configuration valid. No services started.\n'
  exit 0
fi
docker info >/dev/null 2>&1 || fail "Docker daemon unavailable."
compose up -d
compose ps
i=0
while [ "$i" -lt 24 ]; do
  if [ "$(curl -fsS --max-time 5 "https://$domain/healthz" 2>/dev/null || true)" = desklink-ok ]; then
    printf 'DeskLink HTTPS ready at https://%s\n' "$domain"
    printf 'Use the key from the private .env file on your desktop.\n'
    exit 0
  fi
  i=$((i+1))
  sleep 4
done
fail "HTTPS not verified. Check DNS, ports 80/443, and docker compose logs --tail=50 https."
