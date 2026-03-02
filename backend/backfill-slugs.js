const { Pool } = require('pg');

const pool = new Pool({
    connectionString: 'postgresql://nixjosue:***ELIMINADO***@localhost:5432/SOMAdb'
});

function slugify(text) {
    return text
        .toString()
        .toLowerCase()
        .trim()
        .replace(/\s+/g, '-')
        .replace(/[^\w\-]+/g, '')
        .replace(/\-\-+/g, '-')
        .replace(/^-+/, '')
        .replace(/-+$/, '');
}

async function run() {
    try {
        console.log('🔌 Connecting to database...');
        const res = await pool.query('SELECT id, name FROM savings_groups WHERE slug IS NULL');
        console.log(`Found ${res.rows.length} groups to backfill.`);

        for (const group of res.rows) {
            const baseSlug = slugify(group.name);
            const uniqueSuffix = Math.random().toString(36).substring(2, 6);
            const slug = `${baseSlug}-${uniqueSuffix}`;

            await pool.query('UPDATE savings_groups SET slug = $1 WHERE id = $2', [slug, group.id]);
            console.log(`✓ Updated "${group.name}" -> ${slug}`);
        }
        console.log('✅ Backfill complete.');
    } catch (e) {
        console.error('❌ Error:', e.message);
    } finally {
        await pool.end();
    }
}

run();
