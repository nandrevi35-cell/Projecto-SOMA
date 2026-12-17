// Carga en la copia local (base soma_local, puerto 5433) un volcado SQL de producción y la deja
// incapaz de escribir a nadie (docs/copia-local.md → «Copia real»). Lo usa scripts/copia-local.sh real.
const { Client } = require('pg');
const fs = require('fs');

(async () => {
  const [file, testHash] = process.argv.slice(2);
  if (!file || !testHash) throw new Error('Uso: load-prod-copy.cjs <volcado.sql> <hash-de-prueba>');
  const conn = { host: '127.0.0.1', port: 5433, user: 'soma' };
  const admin = new Client({ ...conn, database: 'postgres' });
  await admin.connect();
  await admin.query('DROP DATABASE IF EXISTS soma_local WITH (FORCE)');
  await admin.query('CREATE DATABASE soma_local');
  await admin.end();

  const db = new Client({ ...conn, database: 'soma_local' });
  await db.connect();
  // pg_dump ≥ 15.14 trae \restrict/\unrestrict (órdenes de psql): no son SQL.
  await db.query(fs.readFileSync(file, 'utf8').split('\n').filter((l) => !l.startsWith('\\')).join('\n'));
  await db.query('SET search_path TO public'); // el volcado lo deja vacío
  // Nada viejo queda por enviar (además WhatsApp apunta a un puerto muerto).
  const deliveries = await db.query(`UPDATE notification_deliveries SET state = 'review', lease_until = NULL,
      error = 'Copia local: no se envía' WHERE state NOT IN ('accepted','delivered','read','review')`);
  await db.query(`UPDATE notification_logs SET status = 'failed' WHERE status = 'queued'`);
  const outbox = await db.query(`UPDATE receipt_notification_outbox SET completed_at = NOW(),
      error = 'Copia local: no se envía' WHERE completed_at IS NULL`);
  // Nadie usa contraseñas reales de los socios en la PC: todas pasan a la de prueba.
  const users = await db.query(`UPDATE users SET password = $1 WHERE password LIKE '$2%'`, [testHash]);
  const totals = await db.query(`SELECT (SELECT count(*) FROM users) AS usuarios, (SELECT count(*) FROM savings_groups) AS grupos,
      (SELECT count(*) FROM charges) AS cargos, (SELECT count(*) FROM vouchers) AS comprobantes`);
  console.log('Copia real cargada:', totals.rows[0], `· envíos detenidos: ${deliveries.rowCount + outbox.rowCount}`,
    `· contraseñas de prueba: ${users.rowCount}`);
  await db.end();
})().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
