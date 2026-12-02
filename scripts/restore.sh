#!/usr/bin/env bash
#
# Restaura una copia creada por scripts/backup.sh.
#
# Uso seguro (base de prueba, no toca la base de la API):
#   RESTORE_DB=secureup_restore_test ./scripts/restore.sh /var/backups/secureup/secureup-2026-12-01.dump
#
# Restauración destructiva sobre la base real:
#   CONFIRM_RESTORE=yes ./scripts/restore.sh /var/backups/secureup/secureup-2026-12-01.dump
#
# El script detiene la API antes de borrar/recrear la base real y la vuelve a
# iniciar al terminar. Si falla, deja la API detenida para no servir datos a
# medio restaurar.

set -euo pipefail

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd -- "$SCRIPT_DIR/.." && pwd)"
cd "$ROOT_DIR"

DB_SERVICE="${DB_SERVICE:-db}"
DB_USER="${DB_USER:-secureup}"
DB_NAME="${DB_NAME:-secureup}"
RESTORE_DB="${RESTORE_DB:-$DB_NAME}"

if [ "$#" -ne 1 ]; then
    echo "Uso: $0 <archivo.dump>" >&2
    exit 1
fi

DUMP_FILE="$1"

if [ ! -f "$DUMP_FILE" ]; then
    echo "No existe el archivo: $DUMP_FILE" >&2
    exit 1
fi

if [ ! -r "$DUMP_FILE" ]; then
    echo "No se puede leer el archivo: $DUMP_FILE" >&2
    exit 1
fi

if ! [[ "$RESTORE_DB" =~ ^[A-Za-z_][A-Za-z0-9_]*$ ]]; then
    echo "RESTORE_DB solo admite letras, números y guion bajo" >&2
    exit 1
fi

if ! command -v docker >/dev/null 2>&1; then
    echo "docker no está disponible en PATH" >&2
    exit 1
fi

RESTORE_CURRENT=false
if [ "$RESTORE_DB" = "$DB_NAME" ]; then
    RESTORE_CURRENT=true
    if [ "${CONFIRM_RESTORE:-}" != "yes" ]; then
        echo "Restaurar sobre '$DB_NAME' borra los datos actuales." >&2
        echo "Repite con CONFIRM_RESTORE=yes o usa RESTORE_DB=secureup_restore_test." >&2
        exit 1
    fi
    echo "Deteniendo la API antes de restaurar la base real"
    docker compose stop api
fi

echo "Recreando la base $RESTORE_DB"
docker compose exec -T "$DB_SERVICE" psql -U "$DB_USER" -d postgres \
    -v ON_ERROR_STOP=1 \
    -c "DROP DATABASE IF EXISTS \"$RESTORE_DB\" WITH (FORCE);"
docker compose exec -T "$DB_SERVICE" createdb -U "$DB_USER" "$RESTORE_DB"

echo "Restaurando $DUMP_FILE"
docker compose exec -T "$DB_SERVICE" pg_restore \
    -U "$DB_USER" \
    -d "$RESTORE_DB" \
    --exit-on-error \
    < "$DUMP_FILE"

if [ "$RESTORE_CURRENT" = true ]; then
    echo "Iniciando la API"
    docker compose start api
fi

echo "Restauración completada en $RESTORE_DB"
echo "Verifica con:"
echo "  docker compose exec -T $DB_SERVICE psql -U $DB_USER -d $RESTORE_DB -c 'SELECT count(*) FROM users;'"
