#!/usr/bin/env sh
set -eu

export DJANGO_SETTINGS_MODULE="${DJANGO_SETTINGS_MODULE:-config.settings.prod}"

echo "[ShopSphere] Collecting static files..."
python manage.py collectstatic --noinput

echo "[ShopSphere] Running database migrations..."
python manage.py migrate --noinput

echo "[ShopSphere] Checking initial admin bootstrap..."
python manage.py bootstrap_admin

if [ "${SEED_CATALOG_ON_START:-false}" = "true" ]; then
  echo "[ShopSphere] Running idempotent catalog seeder..."
  python manage.py seed_catalog
fi

echo "[ShopSphere] Starting Gunicorn..."
exec gunicorn config.wsgi:application \
  --bind "0.0.0.0:${PORT:-8000}" \
  --workers "${GUNICORN_WORKERS:-3}" \
  --threads "${GUNICORN_THREADS:-2}" \
  --timeout 60 \
  --access-logfile - \
  --error-logfile -
