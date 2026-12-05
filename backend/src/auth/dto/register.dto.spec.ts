import { ValidationPipe } from '@nestjs/common';
import { RegisterDto } from './register.dto';
import { UpdateUserDto } from './update-user.dto';

// Misma configuración que main.ts. Si el formulario manda un campo que el DTO no declara,
// la petición ENTERA se rechaza: el registro estuvo roto de junio a octubre de 2026 por un
// campo "celular" de más. Estos cuerpos son los que arman frontend/src/lib/apiPayloads.ts.
const pipe = new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true });
const validate = (metatype: new () => object, body: object) => pipe.transform(body, { type: 'body', metatype });

const registration = {
    first_name: 'Ana', middle_name: '', last_name: 'Vera', second_last_name: '', cedula: '0912345678',
    fechaNacimiento: '1990-01-01', sexo: 'F', telefono: '0999999999', email: 'ana@example.com', password: 'abcdefgh',
};

describe('DTOs de usuario frente a los formularios', () => {
    it('acepta el cuerpo exacto del formulario de registro', async () => {
        await expect(validate(RegisterDto, registration)).resolves.toBeDefined();
    });

    it('rechaza un celular que no tiene formato 09XXXXXXXX', async () => {
        await expect(validate(RegisterDto, { ...registration, telefono: '+593 99 999 9999' })).rejects.toThrow();
    });

    it('acepta el cuerpo de edición de usuario del panel', async () => {
        await expect(validate(UpdateUserDto, {
            first_name: 'Ana', middle_name: '', last_name: 'Vera', second_last_name: '', cedula: '0912345678',
            email: 'ana@example.com', telefono: '0999999999', fecha_nacimiento: '1990-01-01', sexo: 'M',
        })).resolves.toBeDefined();
    });
});
