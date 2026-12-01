#!/bin/sh
set -eu

: "${POSTGRES_USER:?POSTGRES_USER is required}"
: "${POSTGRES_DB:?POSTGRES_DB is required}"
: "${DB_APP_PASSWORD:?DB_APP_PASSWORD is required}"

# El usuario POSTGRES_USER es el owner/superusuario y solo se usa para migrar.
# La API se conecta con este rol limitado: sin DDL ni privilegios de superusuario.
psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" \
  -v app_password="$DB_APP_PASSWORD" \
  -v db_name="$POSTGRES_DB" <<'EOSQL'
CREATE ROLE secureup_app LOGIN PASSWORD :'app_password';
GRANT CONNECT ON DATABASE :"db_name" TO secureup_app;
GRANT USAGE ON SCHEMA public TO secureup_app;
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO secureup_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT USAGE, SELECT ON SEQUENCES TO secureup_app;
EOSQL
