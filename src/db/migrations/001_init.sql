-- Esquema inicial de SecureUP.
-- El servidor nunca ve la contraseña maestra, la vaultKey ni el contenido en claro.

CREATE EXTENSION IF NOT EXISTS citext;

CREATE TABLE users (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    email           CITEXT NOT NULL UNIQUE,
    -- Argon2id(auth_hash). Nunca el auth_hash en claro.
    auth_verifier   TEXT NOT NULL,
    kdf_salt        BYTEA NOT NULL CHECK (octet_length(kdf_salt) >= 16),
    kdf_version     SMALLINT NOT NULL,
    kdf_iterations  INTEGER NOT NULL
                    CHECK (kdf_iterations BETWEEN 600000 AND 3000000),
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE vault_entries (
    id          UUID PRIMARY KEY,              -- generado en la app (v4)
    user_id     UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    -- [0x01][nonce 12][ciphertext + tag 16]. El servidor no lo interpreta.
    blob        BYTEA NOT NULL CHECK (octet_length(blob) BETWEEN 29 AND 4096),
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX vault_entries_user_id_idx ON vault_entries (user_id);

-- Reservada. Esta entrega NO la usa: el historial vive en Room, en el teléfono.
CREATE TABLE scan_history (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id     UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    url         TEXT NOT NULL,
    verdict     TEXT NOT NULL CHECK (verdict IN ('SAFE', 'SUSPICIOUS', 'DANGEROUS')),
    scanned_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX scan_history_user_scanned_idx
    ON scan_history (user_id, scanned_at DESC);
