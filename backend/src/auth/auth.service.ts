import { Injectable, BadRequestException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { DatabaseService } from '../database.service';
import * as bcrypt from 'bcrypt';
import { WhatsAppService } from '../whatsapp.service';
import { TimeService } from '../time/time.service';
import { HumanizationService } from '../humanization/humanization.service';
import { MessageQueueService } from '../humanization/message-queue.service';

// Flag to disable WhatsApp message sending (verification logic still works)
const DISABLE_WHATSAPP_MESSAGES = false;

@Injectable()
export class AuthService {
    constructor(
        private db: DatabaseService,
        private whatsapp: WhatsAppService,
        private timeService: TimeService,
        private humanization: HumanizationService,
        private messageQueue: MessageQueueService,
        private jwtService: JwtService,
    ) { }

    async register(data: any) {
        // ... (existing register logic) ...
        const { cedula, email, password } = data;

        try {
            // Check if user exists
            const existingUser = await this.db.query(
                'SELECT * FROM users WHERE cedula = $1',
                [cedula]
            );

            if (existingUser.rows.length > 0) {
                const user = existingUser.rows[0];
                if (user.whatsapp_verified) {
                    throw new BadRequestException('El usuario ya está registrado y verificado.');
                }
                return { success: true, user, message: 'Usuario existente' };
            }

            // Hash Password
            const salt = await bcrypt.genSalt(10);
            const hashedPassword = await bcrypt.hash(password, salt);

            // Create User using SIMULATED TIME
            const now = this.timeService.now();

            const result = await this.db.query(
                `INSERT INTO users (first_name, middle_name, second_name, second_last_name, cedula, fecha_nacimiento, telefono, email, password, whatsapp_verified, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, false, $10, $10)
         RETURNING *`,
                [data.first_name, data.middle_name, data.last_name, data.second_last_name, cedula, data.fechaNacimiento, data.telefono, email, hashedPassword, now]
            );

            return { success: true, user: result.rows[0] };
        } catch (error) {
            if (error instanceof BadRequestException) {
                throw error;
            }
            console.error('Error en registro:', error.message);
            throw new BadRequestException('Error al registrar usuario: ' + error.message);
        }
    }

    async checkStatus(cedula: string) {
        // ... (existing checkStatus logic) ...
        try {
            const result = await this.db.query(
                'SELECT whatsapp_verified, first_name FROM users WHERE cedula = $1',
                [cedula]
            );

            if (result.rows.length === 0) {
                return { found: false };
            }

            return {
                found: true,
                whatsapp_verified: result.rows[0].whatsapp_verified,
                name: result.rows[0].first_name
            };
        } catch (error) {
            console.error('Error checking status:', error);
            throw new BadRequestException('Error checking status');
        }
    }

    async login(body: any) {
        // ... (existing login logic) ...
        const { identifier, password } = body;

        // 1. Admin Login
        if (identifier === process.env.ADMIN_USERNAME) {
            const isAdminMatch = await bcrypt.compare(password, process.env.ADMIN_PASSWORD_HASH || '');
            if (isAdminMatch) {
                const token = await this.jwtService.signAsync({ sub: 'admin', role: 'admin' });
                return { success: true, role: 'admin', token };
            } else {
                throw new BadRequestException('Credenciales de administrador incorrectas');
            }
        }

        // 2. User Login
        const result = await this.db.query('SELECT * FROM users WHERE cedula = $1', [identifier]);
        const user = result.rows[0];

        if (!user) {
            throw new BadRequestException('Usuario no encontrado');
        }

        // Verify Password
        const isMatch = await bcrypt.compare(password, user.password);
        if (!isMatch) {
            throw new BadRequestException('Contraseña incorrecta');
        }

        // Check Verifications
        if (!user.whatsapp_verified) {
            throw new BadRequestException('Debes verificar tu número de WhatsApp primero.');
        }

        if (!user.is_active) {
            throw new BadRequestException('Tu cuenta está en espera de aprobación administrativa.');
        }

        const token = await this.jwtService.signAsync({ sub: user.id, role: 'user' });
        return { success: true, role: 'user', token, user: { ...user, password: undefined } };
    }

    async getPendingUsers() {
        const result = await this.db.query(`
            SELECT u.id, u.first_name, u.middle_name, u.second_name as last_name, u.second_last_name, u.cedula, u.email, u.telefono, u.whatsapp_verified, u.is_active, u.fecha_nacimiento, u.created_at,
            array_remove(array_agg(DISTINCT sg.name), NULL) as group_names
            FROM users u
            LEFT JOIN group_members gm ON u.id = gm.user_id
            LEFT JOIN savings_groups sg ON gm.group_id = sg.id
            WHERE u.is_active = false
            GROUP BY u.id
            ORDER BY u.created_at DESC
        `);
        return result.rows;
    }

    async getAllUsers() {
        const result = await this.db.query(`
            SELECT u.id, u.first_name, u.middle_name, u.second_name as last_name, u.second_last_name, u.cedula, u.email, u.telefono, u.whatsapp_verified, u.is_active, u.fecha_nacimiento, u.created_at,
            array_remove(array_agg(DISTINCT sg.name), NULL) as group_names
            FROM users u
            LEFT JOIN group_members gm ON u.id = gm.user_id
            LEFT JOIN savings_groups sg ON gm.group_id = sg.id
            GROUP BY u.id
            ORDER BY u.second_name ASC, u.second_last_name ASC, u.first_name ASC
        `);
        return result.rows;
    }

    async approveUser(id: string) {
        // 1. Get user to send WhatsApp
        const userResult = await this.db.query('SELECT * FROM users WHERE id = $1', [id]);
        const user = userResult.rows[0];

        if (!user) throw new BadRequestException('Usuario no encontrado');

        // 2. Approve in DB
        const result = await this.db.query(
            'UPDATE users SET is_active = true WHERE id = $1 RETURNING *',
            [id]
        );

        // 3. Queue Humanized Notification (sequential delivery with random delays)
        if (user.telefono && !DISABLE_WHATSAPP_MESSAGES) {
            const humanResponse = this.humanization.getResponse('approval', {
                firstName: user.first_name,
                lastName: user.second_name
            });

            // Add to queue - messages sent one by one with random delays between each
            this.messageQueue.enqueue(user.telefono, humanResponse.text);
        }

        return { success: true, user: result.rows[0] };
    }

    async suspendUser(id: string) {
        const result = await this.db.query(
            'UPDATE users SET is_active = false WHERE id = $1 RETURNING *',
            [id]
        );
        return { success: true, user: result.rows[0] };
    }

    async updateUser(id: string, data: any) {
        const { first_name, middle_name, last_name, second_last_name, cedula, email, telefono, fecha_nacimiento } = data;

        const now = this.timeService.now();
        const result = await this.db.query(
            `UPDATE users 
             SET first_name = $1, middle_name = $2, second_name = $3, second_last_name = $4, cedula = $5, email = $6, telefono = $7, fecha_nacimiento = $8, updated_at = $9
             WHERE id = $10
             RETURNING *`,
            [first_name, middle_name, last_name, second_last_name, cedula, email, telefono, fecha_nacimiento, now, id]
        );
        return { success: true, user: result.rows[0] };
    }

    async bulkApproveUsers(ids: string[]) {
        // 1. Get users to notify them (optional, maybe skip notification for bulk to avoid spamming or hit rate limits? 
        // Let's notify them one by one but catch errors so it doesn't fail the whole batch)

        // Transaction-like approach would be better, but simple loop is fine for this scale
        const results = [];
        for (const id of ids) {
            try {
                const res = await this.approveUser(id);
                results.push({ id, status: 'fulfilled', value: res });
            } catch (e) {
                results.push({ id, status: 'rejected', reason: e });
            }
        }
        return { success: true, results };
    }

    async bulkSuspendUsers(ids: string[]) {
        const result = await this.db.query(
            'UPDATE users SET is_active = false WHERE id = ANY($1) RETURNING id',
            [ids]
        );
        return { success: true, updated: result.rowCount };
    }

    // --- RECOVERY LOGIC ---

    async recoverRequest(cedula: string) {
        const result = await this.db.query('SELECT * FROM users WHERE cedula = $1', [cedula]);
        const user = result.rows[0];

        if (!user) {
            // Security: Don't reveal if user exists or not, but for UX we might want to say "Check your info"
            throw new BadRequestException('No encontramos un usuario con esa cédula.');
        }

        if (!user.telefono) {
            throw new BadRequestException('El usuario no tiene un teléfono registrado.');
        }

        // Generate 6-digit OTP
        const otp = Math.floor(100000 + Math.random() * 900000).toString();

        // Expiration: 15 minutes from now (using SIMULATED time)
        const now = this.timeService.now();
        const expiresAt = new Date(now.getTime() + 15 * 60000);

        // Save to DB (Plain text for now due to VARCHAR(6) limit)
        await this.db.query(
            'UPDATE users SET recovery_token = $1, recovery_expires_at = $2 WHERE id = $3',
            [otp, expiresAt, user.id]
        );

        // Send Humanized WhatsApp message
        if (!DISABLE_WHATSAPP_MESSAGES) {
            const humanResponse = this.humanization.getResponse('recovery', {
                firstName: user.first_name,
                lastName: user.second_name,
                otp: otp
            });

            // Use the queue for consistent delivery (even for single messages)
            this.messageQueue.enqueue(user.telefono, humanResponse.text);
        } else {
            console.log(`[DISABLED] Would send OTP ${otp} to ${user.telefono}`);
        }

        return { success: true, message: 'Código enviado' };
    }

    async recoverVerify(body: any) {
        const { cedula, otp, newPassword } = body;

        const result = await this.db.query('SELECT * FROM users WHERE cedula = $1', [cedula]);
        const user = result.rows[0];

        if (!user) {
            throw new BadRequestException('Usuario no encontrado.');
        }

        // Validate Token
        if (user.recovery_token !== otp) {
            throw new BadRequestException('Código inválido.');
        }

        // Validate Expiration
        const now = this.timeService.now();
        if (now > new Date(user.recovery_expires_at)) {
            throw new BadRequestException('El código ha expirado.');
        }

        // Update Password
        const salt = await bcrypt.genSalt(10);
        const hashedPassword = await bcrypt.hash(newPassword, salt);

        await this.db.query(
            'UPDATE users SET password = $1, recovery_token = NULL, recovery_expires_at = NULL WHERE id = $2',
            [hashedPassword, user.id]
        );

        return { success: true, message: 'Contraseña actualizada correctamente.' };
    }

    async deleteUser(id: string) {
        const client = await this.db.getClient();
        try {
            await client.query('BEGIN');


            // 2. Delete Charges
            await client.query('DELETE FROM charges WHERE user_id = $1', [id]);

            // 3. Delete Group Memberships (Explicitly, although CASCADE should handle it)
            await client.query('DELETE FROM group_members WHERE user_id = $1', [id]);

            // 4. Delete User
            const result = await client.query('DELETE FROM users WHERE id = $1 RETURNING *', [id]);

            if (result.rowCount === 0) {
                throw new BadRequestException('Usuario no encontrado');
            }

            await client.query('COMMIT');
            return { success: true, message: 'Usuario y todos sus datos asociados eliminados correctamente.' };
        } catch (error) {
            await client.query('ROLLBACK');
            console.error('Error deleting user:', error);
            throw new BadRequestException('Error al eliminar usuario: ' + error.message);
        } finally {
            client.release();
        }
    }

    async bulkDeleteUsers(ids: string[]) {
        if (!ids || ids.length === 0) return { success: true, count: 0 };

        const client = await this.db.getClient();
        try {
            await client.query('BEGIN');

            console.log(`Deleting bulk users: ${ids.length}`);


            // 2. Delete Charges
            await client.query('DELETE FROM charges WHERE user_id = ANY($1)', [ids]);

            // 3. Delete Group Memberships
            await client.query('DELETE FROM group_members WHERE user_id = ANY($1)', [ids]);

            // 4. Delete Users
            const result = await client.query('DELETE FROM users WHERE id = ANY($1)', [ids]);

            await client.query('COMMIT');
            return {
                success: true,
                message: `${result.rowCount} usuarios y sus datos asociados eliminados correctamente.`,
                count: result.rowCount
            };
        } catch (error) {
            await client.query('ROLLBACK');
            console.error('Error in bulkDeleteUsers:', error);
            throw new BadRequestException('Error al realizar la eliminación masiva: ' + error.message);
        } finally {
            client.release();
        }
    }
}
