# SecureUP Backend

API REST del proyecto académico **SecureUP** (Desarrollo de Aplicaciones Móviles, U3). La consume la app Android: https://github.com/RyuheiRG/SecureUP.

> **Estado:** en construcción. Todavía no hay código; el orden de implementación está en [`AGENTS.md`](AGENTS.md) §9.
> **Contrato:** [`BACKEND.md`](BACKEND.md) es la fuente de verdad de rutas, campos, esquema y criptografía.

## Qué hace

1. Registra y autentica usuarios con `auth_hash`, nunca con la contraseña maestra.
2. Emite y verifica JWT de vida corta.
3. Guarda blobs cifrados de la bóveda sin poder descifrarlos.
4. Hace de proxy a Google Safe Browsing.
5. Elimina la cuenta y sus datos en cascada (pendiente de diseño).

El servidor **nunca** ve la contraseña maestra, la `vaultKey` ni el contenido en claro de la bóveda.

## Stack

Node.js LTS (22) · Express 5 · PostgreSQL 16 · Docker Compose.

## Puesta en marcha

> Requiere Node.js 22+, Docker y `docker compose`. Estos comandos aplican cuando exista el esqueleto descrito en `AGENTS.md` §9.

```bash
cp .env.example .env      # completar los valores CAMBIAR
docker compose up -d      # api + postgres
npm install
npm test
```

La API queda en `http://localhost:8080` y `GET /health` debe responder `{"status":"ok"}`.

## Documentación

- [`BACKEND.md`](BACKEND.md): contrato completo (endpoints, esquema, criptografía, despliegue).
- [`AGENTS.md`](AGENTS.md): reglas de trabajo del repositorio.

## Seguridad

- Sin secretos en el repositorio: todo va en `.env`, que está en `.gitignore`.
- Solo HTTPS en producción; la base de datos no se expone fuera de la red de Docker.
- No se registran contraseñas, `auth_hash`, tokens ni blobs.
