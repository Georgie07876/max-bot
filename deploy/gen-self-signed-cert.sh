#!/usr/bin/env sh
# Самоподписанный сертификат для локального теста HTTPS.
# Для production используйте Let's Encrypt (см. deploy/README.md).
set -e

DIR="$(cd "$(dirname "$0")" && pwd)/certs"
mkdir -p "$DIR"

openssl req -x509 -nodes -newkey rsa:2048 -days 365 \
  -keyout "$DIR/privkey.pem" \
  -out "$DIR/fullchain.pem" \
  -subj "/CN=localhost" \
  -addext "subjectAltName=DNS:localhost,IP:127.0.0.1"

echo "✅ Сертификат создан: $DIR/fullchain.pem (ключ: privkey.pem)"
