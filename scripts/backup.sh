#!/usr/bin/env bash
#
# Copia diaria de PostgreSQL con pg_dump en formato custom comprimido.
# Retención: 7 copias diarias (la de hoy y las 6 anteriores).
#
# Uso:
#   ./scripts/backup.sh
#   BACKUP_DIR=/var/backups/secureup ./scripts/backup.sh
#
# Requiere que los contenedores api/db estén creados y que el usuario que lo
# ejecuta pueda usar docker compose. Programar desde cron, por ejemplo:
#   15 3 * * * cd /opt/secureup-backend && BACKUP_DIR=/var/backups/secureup ./scripts/backup.sh >> /var/log/secureup-backup.log 2>&1

set -euo pipefail

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd -- "$SCRIPT_DIR/.." && pwd)"
cd "$ROOT_DIR"

BACKUP_DIR="${BACKUP_DIR:-/var/backups/secureup}"
RETENTION_DAYS="${RETENTION_DAYS:-7}"
DB_SERVICE="${DB_SERVICE:-db}"
DB_USER="${DB_USER:-secureup}"
DB_NAME="${DB_NAME:-secureup}"

if ! [[ "$RETENTION_DAYS" =~ ^[0-9]+$ ]] || [ "$RETENTION_DAYS" -lt 1 ]; then
    echo "RETENTION_DAYS debe ser un entero positivo" >&2
    exit 1
fi

if ! command -v docker >/dev/null 2>&1; then
    echo "docker no está disponible en PATH" >&2
    exit 1
fi

umask 077
mkdir -p "$BACKUP_DIR"
chmod 700 "$BACKUP_DIR"

STAMP="$(date -u +%Y-%m-%d)"
TARGET="$BACKUP_DIR/secureup-$STAMP.dump"
TEMP="$TARGET.tmp"

cleanup() {
    rm -f "$TEMP"
}
trap cleanup EXIT

echo "Creando copia de $DB_NAME en $TARGET"
docker compose exec -T "$DB_SERVICE" \
    pg_dump -U "$DB_USER" -d "$DB_NAME" \
    --format=custom \
    --compress=9 \
    --lock-wait-timeout=30s \
    > "$TEMP"

if [ ! -s "$TEMP" ]; then
    echo "pg_dump produjo un archivo vacío; no se reemplaza la copia anterior" >&2
    exit 1
fi

mv "$TEMP" "$TARGET"
chmod 600 "$TARGET"

# Conserva la copia de hoy y las seis anteriores. -mtime +6 elimina las que
# tienen más de 6 días completos (es decir, mantiene 7 fechas diarias).
find "$BACKUP_DIR" -maxdepth 1 -type f -name 'secureup-*.dump' -mtime +6 -print -delete

echo "Copia completada: $TARGET"
echo "Copias conservadas:"
find "$BACKUP_DIR" -maxdepth 1 -type f -name 'secureup-*.dump' -printf '%f\n' | sort
