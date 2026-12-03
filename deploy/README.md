# Despliegue en EC2

Guía reproducible para publicar la API SecureUP en una instancia EC2 con Docker
Compose, PostgreSQL local y nginx con TLS de Let's Encrypt. La app Android solo
acepta HTTPS en release, así que este paso es obligatorio antes de repartir el
APK.

## 1. Arquitectura

```text
Internet
  │ 443/80
  ▼
nginx (host) ──► API Node (127.0.0.1:8080, contenedor)
                     │
                     ▼
                 PostgreSQL (red interna de Docker, sin puertos publicados)
```

- La API se publica solo en loopback (`127.0.0.1:8080`); nginx es el único
  servicio expuesto.
- PostgreSQL no publica puertos.
- Los datos viven en el volumen Docker `secureup_pgdata`, sobre el disco EBS de
  la instancia.

## 2. Infraestructura esperada

| Recurso | Valor |
| --- | --- |
| SO | Ubuntu 26.04 LTS |
| Instancia | `t3.small` recomendada (`t3.micro` puede quedarse corta con PostgreSQL + Node) |
| IP | **Elastic IP** asociada (necesaria para restringir la API key de Google) |
| Disco | EBS de 16 GB o más |
| DNS | `api.tudominio.com` → Elastic IP |

### Security group

| Puerto | Origen | Motivo |
| --- | --- | --- |
| `22/tcp` | Solo la IP del administrador (`x.x.x.x/32`) | SSH |
| `80/tcp` | `0.0.0.0/0` y `::/0` | Redirección a HTTPS y renovación certbot |
| `443/tcp` | `0.0.0.0/0` y `::/0` | API |
| `5432/tcp` | **Cerrado** | PostgreSQL solo en la red de Docker |
| `8080/tcp` | **Cerrado** | La API solo escucha en loopback |

No abras `5432` ni `8080`. Si usas UFW además del security group:

```bash
sudo ufw allow OpenSSH
sudo ufw allow 'Nginx Full'
sudo ufw enable
```

## 3. Preparar el servidor

```bash
sudo apt update
sudo apt install -y docker.io docker-compose-v2 nginx certbot
sudo systemctl enable --now docker nginx
sudo usermod -aG docker "$USER"
```

Cierra y vuelve a entrar por SSH para aplicar el grupo `docker`.

Clona el repositorio y entra al directorio:

```bash
sudo mkdir -p /opt/secureup-backend
sudo chown "$USER":"$USER" /opt/secureup-backend
git clone https://github.com/RyuheiRG/backend-secureup.git /opt/secureup-backend
cd /opt/secureup-backend
git checkout develop
```

> Despliega una rama o tag ya revisado. No despliegues cambios sin pasar
> `npm run lint` y `npm test`.

## 4. Variables de entorno

```bash
cp .env.production.example .env
chmod 600 .env
```

Completa todos los `CAMBIAR`:

- `JWT_SECRET` y `PENDING_SALT_SECRET`: 32 bytes en base64 (`openssl rand -base64 32`).
- `DB_PASSWORD` y `DB_APP_PASSWORD`: `openssl rand -hex 32`.
- `DATABASE_URL` y `MIGRATION_DATABASE_URL`: mismos passwords que las variables
  anteriores, host `db`.
- `SAFE_BROWSING_API_KEY`: clave restringida a la API Safe Browsing y a la
  Elastic IP.

Nunca subas `.env` a Git. Si una clave real aparece en el repositorio, rótala.

En un volumen nuevo, `db/init/001-app-role.sh` crea el rol limitado
`secureup_app`. Si el volumen ya existía, el script no se ejecuta: crea el rol a
mano con el SQL de ese archivo o recrea el volumen (**destructivo**).

## 5. Levantar API y base

```bash
docker compose up -d --build
docker compose ps
curl -fsS http://127.0.0.1:8080/health
```

La API aplica las migraciones al arrancar. Revisa que ambos contenedores estén
`healthy`:

```bash
docker compose logs --tail=100 api
```

## 6. nginx y TLS con certbot

### 6.1 Certificado inicial con webroot

```bash
sudo mkdir -p /var/www/certbot
```

Crea un servidor HTTP temporal para el desafío ACME:

```bash
sudo tee /etc/nginx/conf.d/secureup-bootstrap.conf >/dev/null <<'EOF'
server {
    listen 80;
    listen [::]:80;
    server_name api.example.com;

    location ^~ /.well-known/acme-challenge/ {
        root /var/www/certbot;
        default_type text/plain;
    }

    location / {
        return 404;
    }
}
EOF

sudo nginx -t
sudo systemctl reload nginx
```

Sustituye `api.example.com` por tu dominio real y emite el certificado:

```bash
sudo certbot certonly --webroot -w /var/www/certbot \
  -d api.example.com \
  --email tu-correo@example.com \
  --agree-tos --no-eff-email
```

### 6.2 Instalar la configuración definitiva

```bash
sudo rm /etc/nginx/conf.d/secureup-bootstrap.conf
sudo cp deploy/nginx.conf /etc/nginx/conf.d/secureup.conf
sudo sed -i 's/api\.example\.com/api.tudominio.com/g' /etc/nginx/conf.d/secureup.conf
sudo nginx -t
sudo systemctl reload nginx
```

`deploy/nginx.conf` incluye:

- TLS 1.2/1.3 y HSTS (`max-age=31536000; includeSubDomains`).
- `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`.
- `client_max_body_size 6m`.
- `X-Forwarded-For` **sobrescrito** con `$remote_addr` y `X-Forwarded-Proto`.
- `limit_req` para `/api/auth/*` y `/health`, con `429`.
- Proxy a `127.0.0.1:8080`; la API no se expone directamente.

No agregues helmet en la API: las cabeceras se aplican una sola vez, en nginx.

### 6.3 Renovación automática

El paquete `certbot` instala un timer de systemd. Comprueba:

```bash
systemctl list-timers | grep certbot
sudo certbot renew --dry-run
```

Añade un hook para recargar nginx tras renovar:

```bash
sudo mkdir -p /etc/letsencrypt/renewal-hooks/deploy
printf '#!/bin/sh\nsystemctl reload nginx\n' | \
  sudo tee /etc/letsencrypt/renewal-hooks/deploy/reload-nginx.sh >/dev/null
sudo chmod +x /etc/letsencrypt/renewal-hooks/deploy/reload-nginx.sh
```

HSTS se envía desde el primer despliegue. No lo actives en un dominio que aún no
tenga TLS estable; si necesitas probar, comenta temporalmente esa cabecera.

## 7. Verificación

```bash
curl -fsS https://api.tudominio.com/health
curl -sSI https://api.tudominio.com/health
```

Comprueba en las cabeceras:

- `Strict-Transport-Security`
- `X-Content-Type-Options: nosniff`
- `X-Frame-Options: DENY`
- `Referrer-Policy: no-referrer`

Prueba también:

```bash
# Redirección HTTP -> HTTPS
curl -sSI http://api.tudominio.com/health | grep -i '^location:'

# Rate limit de nginx (debe devolver 429 tras la ráfaga)
for i in $(seq 1 40); do curl -s -o /dev/null -w '%{http_code}\n' https://api.tudominio.com/health; done | sort | uniq -c
```

El límite exacto de negocio sigue en Express (`BACKEND.md` §7.2). nginx solo es
una capa gruesa de defensa.

> `X-Forwarded-For` se sobrescribe a propósito. Si algún día pones Cloudflare,
> un ALB u otro proxy delante, ajusta `set_real_ip_from`/`real_ip_header` y
> revisa `trust proxy`; no confíes en cabeceras que el cliente pueda falsificar.

## 8. Backups y restauración

### Copia diaria

```bash
sudo mkdir -p /var/backups/secureup
sudo chown "$USER":"$USER" /var/backups/secureup
BACKUP_DIR=/var/backups/secureup ./scripts/backup.sh
```

Cron sugerido:

```cron
15 3 * * * cd /opt/secureup-backend && BACKUP_DIR=/var/backups/secureup ./scripts/backup.sh >> /var/log/secureup-backup.log 2>&1
```

El script:

- usa `pg_dump --format=custom --compress=9`,
- escribe primero un archivo temporal y solo lo renombra si no está vacío,
- aplica permisos `600`,
- conserva 7 copias diarias (`-mtime +6`).

Las copias contienen hashes y blobs cifrados, pero siguen siendo sensibles:
protégelas y considera cifrado adicional en S3/EBS.

### Probar una restauración sin tocar producción

```bash
# 1. Crear una copia
BACKUP_DIR=./backups ./scripts/backup.sh

# 2. Restaurar en una base de prueba
RESTORE_DB=secureup_restore_test ./scripts/restore.sh ./backups/secureup-YYYY-MM-DD.dump

# 3. Verificar datos
docker compose exec -T db psql -U secureup -d secureup_restore_test \
  -c 'SELECT count(*) AS users FROM users;'
docker compose exec -T db psql -U secureup -d secureup_restore_test \
  -c 'SELECT count(*) AS migrations FROM schema_migrations;'

# 4. Borrar la base de prueba
docker compose exec -T db dropdb -U secureup secureup_restore_test
```

### Restauración real (destructiva)

```bash
CONFIRM_RESTORE=yes ./scripts/restore.sh /var/backups/secureup/secureup-YYYY-MM-DD.dump
```

El script detiene la API, recrea la base, restaura con `pg_restore
--exit-on-error` y vuelve a iniciar la API. Si falla, deja la API detenida para
no servir datos a medio restaurar.

## 9. Operación

```bash
docker compose logs -f api
docker compose restart api
docker compose up -d --build        # actualizar tras git pull
```

- `restart: unless-stopped` mantiene los servicios arriba.
- Activa `unattended-upgrades` para parches de seguridad.
- No uses `docker compose down -v` en producción: borra el volumen de datos.
- Rota `JWT_SECRET` solo si aceptas cerrar todas las sesiones.
- Si cambias `PENDING_SALT_SECRET`, los registros a medio hacer pueden fallar;
  las cuentas existentes conservan su salt.

## 10. Checklist antes de repartir el APK

- [ ] `https://api.tudominio.com/health` responde `200`.
- [ ] Certificado válido y renovación probada con `certbot renew --dry-run`.
- [ ] Cabeceras de seguridad presentes.
- [ ] `SAFE_BROWSING_API_KEY` restringida a la Elastic IP y con cuota suficiente.
- [ ] Registro, login y `/api/qr-check` probados desde un teléfono limpio.
- [ ] Backup ejecutado y restauración de prueba verificada.
- [ ] APK release compilado con `-Psecureup.apiBaseUrl=https://api.tudominio.com/`.
- [ ] `5432` y `8080` cerrados en el security group.
