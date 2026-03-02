ALTER TABLE users ADD COLUMN IF NOT EXISTS is_active BOOLEAN DEFAULT false;

-- Opcional: Aprobar al usuario existente si lo deseas
UPDATE users SET is_active = false WHERE whatsapp_verified = true;
