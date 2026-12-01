# SecureUP Backend

API REST del proyecto académico **SecureUP** (Desarrollo de Aplicaciones Móviles, U3). La consume la app Android: https://github.com/RyuheiRG/SecureUP.

> **Contrato:** [`BACKEND.md`](BACKEND.md) es la fuente de verdad de rutas, campos, esquema y criptografía.
> **Reglas de trabajo:** [`AGENTS.md`](AGENTS.md).

## Qué hace

1. Registra y autentica usuarios con `auth_hash`, nunca con la contraseña maestra.
2. Emite y verifica JWT de vida corta.
3. Guarda blobs cifrados de la bóveda sin poder descifrarlos (26.3.1).
4. Hace de proxy a Google Safe Browsing.
5. Elimina la cuenta y sus datos en cascada (pendiente de diseño).

El servidor **nunca** ve la contraseña maestra, la `vaultKey` ni el contenido en claro de la bóveda.

## Estado

Fase 5: autenticación con Argon2id y JWT, más `POST /api/qr-check` con validación
de URL, proxy a Google Safe Browsing, caché y rate limit. La llamada real a Safe
Browsing está probada con una URL segura y las URLs de prueba de Google
(`testsafebrowsing.appspot.com`). Faltan el CRUD de la bóveda (26.3.1) y
eliminar cuenta (pendiente de diseño).

## Stack

Node.js 22 o superior (probado con 24) · Express 5 · PostgreSQL 16 · `@node-rs/argon2` · `jose` · `zod` · `pg` · `pino` · `express-rate-limit`.

## Puesta en marcha

Requiere Docker Desktop y un `.env` local (ignorado por Git):

```powershell
cp .env.example .env      # completar los valores CAMBIAR
docker compose up -d --build
docker compose ps
curl http://127.0.0.1:8080/health
```

- API: `http://127.0.0.1:8080`, publicada solo en loopback.
- PostgreSQL: sin puertos publicados, solo en la red interna de Docker.
- `docker compose down` conserva los datos; `docker compose down -v` los borra (**destructivo**).
- En una base nueva, `db/init/001-app-role.sh` crea el rol limitado `secureup_app`. Si el volumen `pgdata` ya existía, el script no se ejecuta: crea el rol a mano con el SQL de ese archivo o, solo en desarrollo, recrea la base con `docker compose down -v` (**destructivo**).

Respuesta esperada de `/health`:

```json
{ "status": "ok", "uptime_seconds": 12 }
```

## Endpoints

| Método | Ruta | Auth | Estado |
|---|---|---|---|
| GET | `/health` | No | Listo |
| GET | `/api/auth/salt?email=` | No | Listo |
| POST | `/api/auth/register` | No | Listo |
| POST | `/api/auth/login` | No | Listo |
| POST | `/api/qr-check` | Sí | Listo (sin API key: `503`) |

### Flujo de autenticación

1. La app pide `GET /api/auth/salt?email=...`.
2. Deriva en el dispositivo `masterKey`, `auth_hash` y `vaultKey` (PBKDF2 + HKDF).
3. Envía `auth_hash` a `POST /api/auth/register` o `POST /api/auth/login`.
4. El servidor guarda **Argon2id(auth_hash)** en `auth_verifier` y devuelve un JWT.

Argon2id: `memoryCost=19456`, `timeCost=2`, `parallelism=1`, `outputLen=32`. JWT HS256 de 30 minutos con `iss`, `aud` y `sub`; no hay refresh token. Para correos desconocidos el salt es determinista y estable, y el error de login es genérico con un verificador señuelo para igualar tiempos.

### Verificación de QR

`POST /api/qr-check` requiere `Authorization: Bearer <jwt>` y `{ "url": "https://..." }`. Valida esquema `http`/`https`, longitud y ausencia de credenciales embebidas; consulta `threatMatches:find` de Google Safe Browsing; responde `SAFE` o `DANGEROUS` con `threats`, `checked_at` y `cached`. Si falla el upstream o falta la API key, responde `503 UPSTREAM_UNAVAILABLE` (fail-closed). Caché de 5 minutos para `SAFE` y la indicada por Google para `DANGEROUS`. Rate limit: 20/min por usuario autenticado.

## Base de datos y migraciones

Las migraciones SQL viven en `src/db/migrations/` y se aplican automáticamente al arrancar el API. El runner registra cada archivo en `schema_migrations` y usa un advisory lock para evitar ejecuciones simultáneas. Tablas: `users`, `vault_entries` y `scan_history` (esta última reservada; el historial de esta entrega se guarda en Room, en el teléfono).

La API consulta con `DATABASE_URL` y el rol limitado `secureup_app` (solo `SELECT/INSERT/UPDATE/DELETE`). Las migraciones usan `MIGRATION_DATABASE_URL` y el rol owner; el rol de app se crea en `db/init/001-app-role.sh`.

Para aplicarlas manualmente:

```powershell
docker compose exec api npm run db:migrate
```

## Pruebas

```powershell
npm run lint               # verificación de sintaxis de src/ y test/
npm test                   # 29 pruebas unitarias
.\scripts\test-integration.ps1   # integración contra API y base reales
npm audit --omit=dev
```

El script de integración copia `test/` al contenedor, ejecuta las pruebas y reinicia el API para limpiar los rate limits en memoria. Las pruebas unitarias usan un upstream falso; la integración real con Google se comprobó con `https://example.com/` y las URLs de prueba de `testsafebrowsing.appspot.com`. Para derivar un `auth_hash` de prueba: `node scripts/derive-test-keys.js 'correct horse battery staple' '<salt-base64>' 600000`.

## Variables de entorno

`.env` está en `.gitignore` y nunca se sube. `.env.example` documenta todas las variables con valores `CAMBIAR`. Al arrancar se validan las obligatorias y los rangos de KDF/JWT. `DATABASE_URL` y `MIGRATION_DATABASE_URL` deben usar los passwords `DB_APP_PASSWORD` y `DB_PASSWORD`, respectivamente. `SAFE_BROWSING_API_KEY` es opcional: si falta, el API arranca con un warning y `/api/qr-check` responde `503`.

## Seguridad

- Sin secretos en el repositorio: todo va en `.env`.
- Solo HTTPS en producción; la base de datos no se expone fuera de Docker.
- La API usa un rol de base sin DDL ni superusuario; las migraciones usan otro rol.
- `pino` registra método, ruta sin query, estado, duración y `request_id`, con redacción de `Authorization`, `auth_hash`, blobs y passwords.
- Errores con formato único de `BACKEND.md` §5.1; nunca stack traces.
