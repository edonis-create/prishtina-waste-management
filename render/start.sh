#!/bin/sh
# Entrypoint of render/Dockerfile: MQTT broker on localhost, then the web app and API on $PORT.
set -eu

# A hosted copy is reachable from the internet, so the documented default password is refused.
require_password() {
  if [ "${#2}" -lt 10 ] || [ "$2" = "Prishtina2026!" ]; then
    echo "Set $1 to a private password of at least 10 characters with letters and digits." >&2
    exit 1
  fi
}
require_password ADMIN_PASSWORD "${ADMIN_PASSWORD:-}"
case "${SEED_TEST_USERS:-1}" in
  0 | false | no | off) ;;
  *) require_password SEED_USER_PASSWORD "${SEED_USER_PASSWORD:-}" ;;
esac

# Restart the broker if it ever exits; telemetry waits in the database outbox meanwhile.
(while true; do mosquitto -c /etc/mosquitto/render.conf || true; sleep 2; done) &

exec uvicorn scripts.serve:app --host 0.0.0.0 --port "${PORT:-10000}" \
  --proxy-headers --forwarded-allow-ips='*'
