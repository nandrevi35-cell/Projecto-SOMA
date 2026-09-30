# Una sesión activa por cuenta

Cada ingreso correcto crea un identificador firmado y sustituye atómicamente la sesión activa de la cuenta. Incluye al administrador. Una contraseña incorrecta no sustituye sesiones. Cada petición protegida verifica firma, expiración y sesión activa en PostgreSQL; no depende de la memoria del proceso ni de un servidor específico.

El panel comprueba la sesión cada 15 segundos mientras está visible y al recuperar el foco. La sesión desplazada regresa al inicio de sesión con el mensaje correspondiente. Un fallo de red no provoca cierre. Varias pestañas del mismo navegador comparten sesión; una respuesta atrasada no debe cerrar una cookie correspondiente a un ingreso más reciente.

Cerrar sesión revoca únicamente su identificador; no puede revocar un ingreso posterior. No se borran registros. La migración aditiva `1787900000000_single-active-session.ts` crea una tabla de control sin modificar usuarios ni tablas financieras. Debe aplicarse antes del despliegue del backend.

Los JWT emitidos antes del despliegue siguen válidos hasta su vencimiento o el primer ingreso nuevo de su cuenta. Desde ese ingreso, solo se admite la sesión activa registrada. Dos personas que compartan deliberadamente la misma cookie representan la misma sesión técnica; este control distingue sesiones, no identidades físicas.

Validación: sustitución para administrador y socio, ingresos simultáneos en PostgreSQL aislado, cierre antiguo frente a sesión nueva, revocación sin borrar filas, transición de JWT anteriores, contraseña incorrecta, guardia de API, aviso de sustitución y tolerancia a caída de red.
