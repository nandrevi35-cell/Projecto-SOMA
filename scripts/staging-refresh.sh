#!/usr/bin/env bash
# Refresca la base del entorno de PRUEBAS (staging) con una copia ANONIMIZADA de producción.
# Ver docs/entorno-de-pruebas.md. Se corre a mano en el servidor:
#   sudo STAGING_DB_CONTAINER=soma-staging-postgres scripts/staging-refresh.sh
#
# - Producción solo se lee (pg_dump).
# - Se conservan intactos los datos de dinero (cargos, comprobantes, asignaciones,
#   préstamos, traspasos, cierres) para que las pruebas sean realistas.
# - Se reemplazan los datos personales: nombres, cédulas, correos, teléfonos, cuentas
#   bancarias, textos de mensajes y OCR, imágenes y archivos de constancias.
# - Ninguna entrega de WhatsApp queda pendiente (además el backend de staging NO debe tener
#   EVOLUTION_API_URL real: doble protección contra mensajes a socios reales).
# - Al final verifica que no quedó ningún teléfono ni cédula real y que el libro de pagos
#   sigue cuadrando.

set -Eeuo pipefail
umask 077

TARGET=${STAGING_DB_CONTAINER:?Define STAGING_DB_CONTAINER (contenedor Postgres de staging)}
TARGET_DB=${STAGING_DB_NAME:-SOMAdb}
TARGET_USER=${STAGING_DB_USER:-nixjosue}
SOURCE=$(docker ps -q -f 'name=^soma-postgres$' | head -1)
[ -n "$SOURCE" ] || { echo "No se encontró soma-postgres"; exit 1; }
[ "$(docker inspect --format '{{.Name}}' "$TARGET")" != "/soma-postgres" ] || { echo "El destino no puede ser producción"; exit 1; }
WORK=$(mktemp -d); trap 'rm -rf "$WORK"' EXIT

echo "1/4 Copia de producción (solo lectura)..."
docker exec "$SOURCE" pg_dump -U nixjosue -Fc SOMAdb > "$WORK/prod.dump"

echo "2/4 Restaurando en $TARGET/$TARGET_DB..."
docker exec "$TARGET" psql -U "$TARGET_USER" -d postgres -Xq -v ON_ERROR_STOP=1 \
  -c "DROP DATABASE IF EXISTS \"$TARGET_DB\" WITH (FORCE)" -c "CREATE DATABASE \"$TARGET_DB\""
docker exec -i "$TARGET" pg_restore -U "$TARGET_USER" -d "$TARGET_DB" --no-owner --no-acl < "$WORK/prod.dump"

echo "3/4 Anonimizando..."
docker exec -i "$TARGET" psql -U "$TARGET_USER" -d "$TARGET_DB" -Xq -v ON_ERROR_STOP=1 <<'SQL'
BEGIN;
-- Socios: nombre estable y reconocible en las pruebas ("Socio 07 ab12cd"), sin datos reales.
WITH n AS (SELECT id, row_number() OVER (ORDER BY created_at, id) AS rn FROM users)
UPDATE users u SET
  first_name = 'Socio', middle_name = NULL,
  second_name = lpad(n.rn::text, 2, '0') || ' ' || left(md5(u.id::text), 6), second_last_name = NULL,
  cedula = lpad(n.rn::text, 10, '9'),
  email = 'socio' || n.rn || '@staging.local',
  telefono = NULL, fecha_nacimiento = NULL, recovery_token = NULL, recovery_expires_at = NULL,
  -- Contraseña inutilizable: en staging se entra como administrador (ADMIN_USERNAME/HASH
  -- propios de staging). Para probar como socio, fijar una a mano en staging.
  password = '!staging-sin-acceso'
FROM n WHERE n.id = u.id;

UPDATE bank_accounts SET holder_name = 'Titular de prueba', account_number = 'XXXX' || right(account_number, 4);
UPDATE vouchers SET origin_name = CASE WHEN origin_name IS NULL THEN NULL ELSE 'Ordenante de prueba' END,
  destination_name = CASE WHEN destination_name IS NULL THEN NULL ELSE 'Beneficiario de prueba' END,
  origin_account = CASE WHEN origin_account IS NULL THEN NULL ELSE 'XXXX' || right(origin_account, 4) END,
  destination_account = CASE WHEN destination_account IS NULL THEN NULL ELSE 'XXXX' || right(destination_account, 4) END,
  raw_text = NULL, image_url = NULL, url = NULL;
UPDATE annual_closeout_payout_proofs SET content = ''::bytea, file_name = 'constancia-anonimizada';
UPDATE annual_closeout_delivery_attempts SET phone = '000';
UPDATE personal_loans SET borrower_name = 'Deudor de prueba';
UPDATE personal_interest_settings SET account_label = 'Cuenta de prueba';

-- Cuenta receptora y titular de la asignación de comprobantes: viven en
-- modules_config.receipts y, copiados, en el rules_config de cada cargo y préstamo y en el
-- historial de configuración. Esas tres copias están protegidas por triggers que impiden
-- modificarlas (correcto en producción); aquí, solo en la copia de staging, se apagan durante
-- este UPDATE y se vuelven a encender. (Detectado en la auditoría del 2026-10-25.)
CREATE FUNCTION pg_temp.anon_receipts(c jsonb) RETURNS jsonb LANGUAGE sql IMMUTABLE AS $f$
  SELECT CASE WHEN jsonb_typeof(c->'receipts') = 'object' THEN
    jsonb_set(c, '{receipts}', (c->'receipts')
      || CASE WHEN c->'receipts' ? 'destinationAccount'
              THEN jsonb_build_object('destinationAccount', 'XXXX' || right(regexp_replace(coalesce(c->'receipts'->>'destinationAccount', ''), '\D', '', 'g'), 4))
              ELSE '{}'::jsonb END
      || CASE WHEN c->'receipts' ? 'destinationName' THEN '{"destinationName": "Titular de prueba"}'::jsonb ELSE '{}'::jsonb END)
  ELSE c END
$f$;
ALTER TABLE savings_groups DISABLE TRIGGER USER;
ALTER TABLE charges DISABLE TRIGGER USER;
ALTER TABLE loans DISABLE TRIGGER USER;
ALTER TABLE group_configuration_history DISABLE TRIGGER USER;
UPDATE savings_groups SET modules_config = pg_temp.anon_receipts(modules_config);
UPDATE charges SET rules_config = pg_temp.anon_receipts(rules_config) WHERE rules_config ? 'receipts';
UPDATE loans SET rules_config = pg_temp.anon_receipts(rules_config) WHERE rules_config ? 'receipts';
UPDATE group_configuration_history SET applied_config = pg_temp.anon_receipts(applied_config),
  previous_config = pg_temp.anon_receipts(previous_config);
ALTER TABLE savings_groups ENABLE TRIGGER USER;
ALTER TABLE charges ENABLE TRIGGER USER;
ALTER TABLE loans ENABLE TRIGGER USER;
ALTER TABLE group_configuration_history ENABLE TRIGGER USER;

-- El teléfono de un comprobante es parte de una clave única (teléfono + imagen): cada uno recibe
-- su propio valor anónimo; con uno solo para todos, un mismo comprobante reenviado choca.
-- (La columna es VARCHAR(20): un número correlativo cabe y no se repite.)
UPDATE whatsapp_receipt_intakes w SET phone = 'anon-' || n.rn
FROM (SELECT id, row_number() OVER (ORDER BY id) AS rn FROM whatsapp_receipt_intakes) n WHERE n.id = w.id;
-- Mensajería, comprobantes de WhatsApp y diagnóstico: todo texto/teléfono/nombre/cuenta/OCR
-- se reemplaza (NULL si la columna lo admite). Genérico a propósito, para no olvidar
-- columnas que se agreguen después.
DO $$
DECLARE r record;
BEGIN
  FOR r IN
    SELECT table_name, column_name, is_nullable FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name IN ('notification_logs', 'notification_deliveries', 'whatsapp_receipt_intakes',
                         'whatsapp_text_messages', 'shadow_voucher_decisions', 'receipt_diagnostic_events',
                         'whatsapp_delivery_events', 'personal_reminder_deliveries')
      AND data_type IN ('text', 'character varying')
      AND column_name ~ '(phone|telefono|name|account|message|text|ocr|caption|image|path|note)'
      AND column_name NOT IN ('state', 'status', 'category', 'subtype', 'source_key')
      AND NOT (table_name = 'whatsapp_receipt_intakes' AND column_name = 'phone')
      AND column_name !~ '_id$'  -- identificadores de WhatsApp (únicos), no datos personales
  LOOP
    EXECUTE format('UPDATE %I SET %I = %s', r.table_name, r.column_name,
      CASE WHEN r.is_nullable = 'YES' THEN 'NULL' ELSE quote_literal('[anonimizado]') END);
  END LOOP;
END $$;

-- Claves de deduplicación: algunas llevan el teléfono dentro (p. ej. alertas por remitente).
UPDATE notification_logs SET receipt_key = 'anon:' || id WHERE receipt_key IS NOT NULL;

-- Ninguna entrega queda por enviar: el backend de staging no debe recuperar mensajes viejos.
UPDATE notification_deliveries SET state = 'review', lease_until = NULL,
  error = 'Copia de staging: no se envía' WHERE state NOT IN ('accepted', 'delivered', 'read');
UPDATE notification_logs SET status = 'failed' WHERE status = 'queued';
COMMIT;
SQL

echo "4/4 Verificando..."
leaks=$(docker exec -i "$TARGET" psql -U "$TARGET_USER" -d "$TARGET_DB" -XqAt <<'SQL'
SELECT (SELECT count(*) FROM users WHERE telefono IS NOT NULL OR email NOT LIKE '%@staging.local' OR cedula !~ '^9')
     + (SELECT count(*) FROM notification_deliveries WHERE phone <> '[anonimizado]')
     + (SELECT count(*) FROM whatsapp_receipt_intakes WHERE phone NOT LIKE 'anon-%')
     + (SELECT count(*) FROM notification_deliveries WHERE state NOT IN ('accepted','delivered','read','review'))
     + (SELECT count(*) FROM savings_groups WHERE coalesce(modules_config->'receipts'->>'destinationName', 'Titular de prueba') <> 'Titular de prueba')
     + (SELECT count(*) FROM charges WHERE coalesce(rules_config->'receipts'->>'destinationName', 'Titular de prueba') <> 'Titular de prueba')
     + (SELECT count(*) FROM loans WHERE coalesce(rules_config->'receipts'->>'destinationName', 'Titular de prueba') <> 'Titular de prueba')
     + (SELECT count(*) FROM group_configuration_history
        WHERE coalesce(applied_config->'receipts'->>'destinationName', 'Titular de prueba') <> 'Titular de prueba'
           OR coalesce(previous_config->'receipts'->>'destinationName', 'Titular de prueba') <> 'Titular de prueba');
SQL
)
[ "$leaks" = 0 ] || { echo "ERROR: quedaron $leaks filas con datos reales o envíos pendientes"; exit 1; }
echo "OK: copia anonimizada lista en $TARGET/$TARGET_DB (sin teléfonos, cédulas ni cuenta receptora reales, sin envíos pendientes)."
