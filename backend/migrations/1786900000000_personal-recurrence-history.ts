import { MigrationBuilder } from 'node-pg-migrate';

export async function up(pgm: MigrationBuilder): Promise<void> {
  pgm.sql(`
        CREATE TABLE personal_recurrence_history (
            id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            recurrence_id UUID NOT NULL REFERENCES personal_recurrences(id) ON DELETE RESTRICT,
            user_id UUID NOT NULL REFERENCES personal_profiles(user_id) ON DELETE RESTRICT,
            event_type VARCHAR(20) NOT NULL CHECK (event_type IN ('created', 'deactivated')),
            actor VARCHAR(100) NOT NULL,
            details JSONB NOT NULL DEFAULT '{}'::jsonb,
            occurred_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
        CREATE INDEX idx_personal_recurrence_history_user
            ON personal_recurrence_history(user_id, occurred_at DESC);
        CREATE UNIQUE INDEX uq_personal_recurrence_history_created
            ON personal_recurrence_history(recurrence_id, event_type)
            WHERE event_type = 'created';

        INSERT INTO personal_recurrence_history (recurrence_id, user_id, event_type, actor, details, occurred_at)
        SELECT r.id, r.user_id, 'created', r.created_by,
            jsonb_build_object(
                'description', r.description,
                'kind', r.kind,
                'frequency', r.frequency,
                'amount', r.amount,
                'start_on', r.start_on,
                'day_of_month', r.day_of_month,
                'day_of_week', r.day_of_week
            ),
            r.created_at
        FROM personal_recurrences r
        WHERE NOT EXISTS (
            SELECT 1 FROM personal_recurrence_history h
            WHERE h.recurrence_id = r.id AND h.event_type = 'created'
        );
    `);
}

export async function down(pgm: MigrationBuilder): Promise<void> {
  pgm.sql(`DROP TABLE IF EXISTS personal_recurrence_history;`);
}
