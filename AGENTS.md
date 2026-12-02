# AGENTS.md — SecureUP Backend

> Lee este archivo completo antes de tocar código. El contrato técnico está en
> [`BACKEND.md`](BACKEND.md): ese documento manda sobre rutas, campos, esquema y
> criptografía. Si algo aquí lo contradice, gana `BACKEND.md` y hay que corregir
> este archivo.
>
> Responde en español. Los identificadores de código van en inglés.

## 1. Qué es este proyecto

API REST del proyecto académico SecureUP (Desarrollo de Aplicaciones Móviles,
U3). La consume la app Android:

- Repositorio de la app: https://github.com/RyuheiRG/SecureUP (rama `develop`)
- Contrato que la app espera: `BACKEND.md` §11

Este repositorio **no contiene código Android** y no debe replicar la interfaz
ni la capa de presentación. Es solo el servidor.

Responsabilidades:

1. Registrar y autenticar usuarios con `auth_hash`, nunca con la contraseña
   maestra.
2. Emitir y verificar JWT de vida corta.
3. Servir de proxy a Google Safe Browsing.
4. Eliminar la cuenta y sus datos en cascada (pendiente de diseño).

El CRUD de la bóveda y el cambio de contraseña maestra quedan **fuera del
alcance de la entrega final**; las tablas `vault_entries` y `scan_history` están
reservadas y sin uso.

Fuera de alcance: descifrar la bóveda, guardar el historial de escaneos (la
tabla `scan_history` está reservada y esta entrega no la usa), sincronización en
tiempo real, notificaciones push, panel web, iOS, biometría.

## 2. Stack y comandos

| Pieza | Elección |
| --- | --- |
| Runtime | Node.js LTS (22 o la LTS vigente) |
| Framework | Express 5 |
| Base de datos | PostgreSQL 16+, driver `pg` (sin ORM) |
| Validación | `zod` |
| Hash de `auth_hash` | Argon2id (19 MiB, t=2, p=1, 32 bytes) |
| JWT | `jose`, HS256 |
| Logs | `pino` con redacción de campos sensibles |
| Rate limit | `express-rate-limit` + `limit_req` de nginx |
| Despliegue | Docker Compose: `api` + `db`, la base sin puertos publicados |

```bash
docker compose up -d       # api + postgres
npm test                   # pruebas
npm run lint               # estilo
npm audit --omit=dev       # dependencias
```

## 3. Reglas de seguridad (no negociables)

1. La contraseña maestra, `masterKey` y `vaultKey` **nunca** llegan al servidor.
   Solo se recibe `auth_hash` (32 bytes en base64) y blobs opacos.
2. `auth_hash` se guarda con **Argon2id**; nunca en claro ni en logs. Si la base
   se filtra, ese valor no debe servir para autenticarse.
3. **Prohibido loggear** `auth_hash`, tokens, `Authorization`, `blob` ni los
   cuerpos de `/api/auth/*` y `/api/vault`. Configura `pino.redact`.
4. Sin secretos en el repositorio: todo en variables de entorno, `.env` fuera de
   git. Los `.env.example` usan `CAMBIAR`. Si aparece una clave real, rótala.
5. Solo HTTPS. La base de datos no se expone fuera de la red de Docker.
6. Validar toda entrada con `zod` antes de tocar la base o llamar a Google.
7. Errores con el formato de `BACKEND.md` §5.1: `code` estable, mensaje
   genérico, `request_id`; nunca stack trace ni detalles internos.
8. Recurso de otro usuario → `404`, nunca `403`.
9. Rate limit según §7.2 en todos los endpoints; `429` con `Retry-After`.
10. SQL siempre parametrizado. Prohibido concatenar valores en la consulta.
11. `DELETE` de cuenta y re-cifrado del vault van en **una transacción**.
12. Si detectas una vulnerabilidad o mala práctica, repórtala aunque no se haya
    pedido.

## 4. Criptografía: qué es del cliente y qué del servidor

El cliente (app Android) ya implementa y **no se reimplementa aquí**:
PBKDF2-HMAC-SHA256, HKDF-Expand de un bloque, AES-256-GCM con nonce de 12 bytes
y AAD = UUID de la entrada.

Del servidor:

- Guardar `kdf_salt` (16 bytes), `kdf_version` y `kdf_iterations` por usuario.
- Aceptar solo `kdf_version = 1` y `kdf_iterations` entre 600 000 y 3 000 000.
- Salt de correos no registrados: `first16(HMAC-SHA256(PENDING_SALT_SECRET,
  "secureup-pending-salt-v1" || email_normalizado))`. Determinista, no se guarda,
  y hace que la respuesta sea indistinguible de la de un usuario real.
- Verificar `auth_hash` con Argon2id; si el usuario no existe, verificar contra un
  verificador señuelo para no filtrar por tiempo. Misma respuesta en ambos casos.
- JWT HS256 con `JWT_SECRET` de 32 bytes: `iss=secureup-api`, `aud=secureup-app`,
  `sub=<uuid>`, `exp` a 30 minutos. Sin refresh token.
- El UUID de cada entrada de la bóveda lo genera el cliente porque es el AAD: no
  lo cambies, no lo regeneres y no lo sustituyas por `gen_random_uuid()`.

## 5. Contrato de la API

`BACKEND.md` §5 define rutas, cuerpos, respuestas y errores. Los nombres de campo
son definitivos porque los DTOs de Retrofit ya dependen de ellos:

`auth_hash`, `kdf_salt`, `kdf_version`, `kdf_iterations`, `access_token`,
`expires_in`, `blob`, `verdict`, `threats`.

No agregues, renombres ni quites campos sin actualizar `BACKEND.md` y avisar al
equipo de la app.

Estado por endpoint:

- Entrega actual: `GET /health`, `GET /api/auth/salt`, `POST /api/auth/register`,
  `POST /api/auth/login`, `POST /api/qr-check`.
- Fuera de alcance: `GET|POST|PUT|DELETE /api/vault`, el re-cifrado atómico y el
  cambio de contraseña maestra. Las tablas quedan reservadas y sin uso.
- Pendiente de diseño: `DELETE /api/account`.
- **No implementes** `POST /api/breach-check`: HIBP se consulta desde la app con
  k-anonimato (solo viaja el prefijo SHA-1 de 5 caracteres).

## 6. Base de datos

- Esquema y SQL inicial: `BACKEND.md` §3.
- Migraciones versionadas en `src/db/migrations` (`001_init.sql`, `002_...`).
- La API consulta con `secureup_app` (solo `SELECT/INSERT/UPDATE/DELETE`); las
  migraciones usan `MIGRATION_DATABASE_URL` con el rol owner. El rol de app se
  crea en `db/init/001-app-role.sh`.
- Integridad en la base, no solo en el código: `UNIQUE(email)`, FK con
  `ON DELETE CASCADE`, `NOT NULL`, `CHECK` de rangos.
- `email` en `CITEXT` y normalizado a `trim().toLowerCase()`.
- `kdf_salt` y `blob` en `BYTEA`; IDs en `UUID`.
- Toda consulta de bóveda filtra por `id` **y** `user_id`.
- Límites: 500 entradas por usuario y 4 KB por blob.

## 7. Git y flujo de trabajo

- `main` es la rama estable; solo recibe merges desde `develop` al cerrar una
  entrega.
- `develop` es la rama de integración. Cada cambio entra por una rama
  `feature/<tema>` o `fix/<tema>` creada desde `develop` y se integra con PR a
  `develop` (`feature/auth-endpoints`, `fix/backend-contract-compliance`).
- Commits en inglés, pequeños, con conventional commits (`feat:`, `fix:`,
  `docs:`, `test:`, `chore:`). Un commit = un cambio con sentido propio.
- Nunca `git push --force` ni `git reset --hard` sin que se pida.
- Antes de commitear: `npm test` y `npm run lint` en verde.
- `.gitattributes` con `* text=auto eol=lf`.
- Nunca se sube `.env`, `node_modules/`, `coverage/` ni `*.log`.
- Una rama = un tema; no mezclar refactor con funcionalidad.

## 8. Pruebas

Los casos obligatorios están en `BACKEND.md` §10.5. Antes de dar por terminado un
endpoint, cubre como mínimo:

- Camino feliz y errores de validación.
- Token ausente, alterado y vencido.
- Aislamiento entre usuarios: B no puede leer ni borrar lo de A → `404`.
- Que no se pueda enumerar cuentas: mismo cuerpo y tiempo exista o no el correo.
- Rate limit → `429` con `Retry-After`.
- Logs sin `Authorization`, `auth_hash`, blobs ni cuerpos de auth/vault.

## 9. Orden de implementación

1. Esqueleto: Express, configuración validada, pool de Postgres, `/health` y
   migración inicial.
2. `GET /api/auth/salt`, `POST /api/auth/register`, `POST /api/auth/login` y JWT.
3. `POST /api/qr-check` con Safe Browsing, caché y timeout.
4. Despliegue: nginx con TLS, backups y CI.
5. `DELETE /api/account` cuando se decida el diseño.

El CRUD de la bóveda y el re-cifrado **no** forman parte de la entrega final.

## 10. Referencias

- Contrato completo: [`BACKEND.md`](BACKEND.md)
- App Android: https://github.com/RyuheiRG/SecureUP
- OWASP Password Storage: https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html
- PostgreSQL: https://www.postgresql.org/docs/current/
- Node.js: https://nodejs.org/docs/latest-v22.x/api/
- Express 5: https://expressjs.com/
- Safe Browsing: https://developers.google.com/safe-browsing
