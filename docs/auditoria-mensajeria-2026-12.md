# Auditoría de la mensajería por WhatsApp (7 de diciembre de 2026)

Revisión de todos los mensajes que SOMA envía y recibe:
- 38 puntos de envío en el backend y 13 servicios con tareas programadas;
- la cola de envío (`notification_deliveries`);
- los webhooks de entrada (comprobantes, textos, estados de entrega, verificación).

Se leyó el código de cada envío: quién lo dispara, a qué hora y con qué reloj, a quién le llega, cómo evita duplicados y qué dice. Los textos se generaron con el código real para comprobarlos.

No se consultó la base de producción: esta sesión no tiene permiso para leerla. Lo que depende de datos reales queda marcado «Verificar en producción».

## Corregido el mismo día

| PR | Qué |
|---|---|
| #106 | El comprobante de quien está en dos grupos va al grupo donde debe algo **ahora** o, si debe en los dos, al único donde el monto coincide. Antes contaba los valores del 2027, que vencen desde enero, y preguntaba «¿Para qué grupo?» en cada comprobante de diciembre. |
| #108 | Redacción de todos los avisos (ver [whatsapp-messages.md](whatsapp-messages.md) → «Concordancia y persona»): <br>• El futuro solo se nombra con datos reales: ya no dice «las cuotas de los próximos meses» cuando no quedan. <br>• Singular o plural según cuántos valores hay. <br>• Tercera persona cuando el aviso lo lee el jefe de familia o el responsable de SOMA. |
| este | **1. Recordatorio diario de una persona** (el mensaje que más se envía): decía «Esto es lo que tiene por pagar *cada persona*:» y debajo «*Tu cuenta:*». El servicio marca la deuda propia como «Tu cuenta», y eso hacía que el texto la tratara como si fueran varias personas. Afectaba a **todos** los recordatorios de un solo socio. <br>**2. Recordatorio al jefe por un dependiente**: uno de los dos saludos le decía «te compartimos el estado de tu cuenta» y no aclaraba que el aviso era por otra persona. Ahora dice «Hola, Rosa. Te escribimos por Eva.» (o «como responsable de SOMA»). <br>**3. Comprobante ilegible de alguien que está en dos grupos**: no recibía ninguna respuesta. El aviso de «no pudimos leer el monto» solo salía con un grupo, y la pregunta «¿Para qué grupo?» necesita el monto. Ahora recibe el mismo aviso que los demás. |

## Decisiones del usuario (7 dic) — aplicadas

1. **Códigos de acceso:** ya no los frena el tope diario de 100 mensajes y tampoco cuentan para ese tope, porque tienen su propio límite de 40 al día (`EnqueueOptions.access`, `source_key` con el prefijo `access:`).
2. **Horario:** lo que SOMA manda solo por calendario (prioridad `scheduled`) sale de 8:00 a 20:00 de Ecuador; fuera de ese horario queda para las 8:00 (`nextSendWindow`). Eso incluye recordatorios, el aviso semanal del suspendido, bienvenida, cumpleaños, atrasos, el chat del grupo y los recordatorios personales. Al principio el horario también frenaba lo que hace la administración desde el panel: un aval asignado a las 20:00 no avisó hasta la mañana siguiente. Se corrigió el mismo día: eso, las respuestas a comprobantes, los códigos y las alertas salen al momento. Los recordatorios personales salen de 9:00 a 19:00.
3. **Grupo cerrado = todo para** (`groups/group-closed.ts`):
   - **Cuándo se cierra:** cuando termina su año o cuando su cierre anual se congela.
   - **Qué se detiene:** recordatorios, multas, atrasos, el aviso semanal del suspendido, cumpleaños y el chat del grupo.
   - **Qué sigue saliendo:** lo que hace la administración a mano.
   - **Comprobantes:** si la persona está en un grupo cerrado y en uno abierto, el pago va al abierto, salvo que escriba o responda otra cosa.
4. **Un solo recordatorio por teléfono:**
   - Un jefe con avisos «a los dos» que comparte número con su familiar recibe un solo mensaje con las dos deudas.
   - Dos personas que usan el mismo celular reciben uno solo, saludadas por su nombre y con la deuda de cada una.
5. **Puntos menores:**
   - El aviso semanal del suspendido suma lo mismo que su confirmación de pago (todo lo que debe, con multas). Solo dice «no genera multas» si lo único que debe es capital de préstamo.
   - Con el registro automático apagado, todo comprobante recibe «en revisión» y no se alerta a la administración por cada uno.
   - «Comprobante en revisión» ahora saluda y dice de qué grupo es.
   - Si se anula un pago familiar, llega un mensaje por teléfono con el total y la parte de cada persona.
   - Los recordatorios personales terminan a las 19:00.
6. **Cuenta para pagar:** si el grupo tiene registrada su cuenta (número y titular, en Configuración → Comprobantes por WhatsApp), aparece en estos avisos:
   - el recordatorio de valores pendientes;
   - el aviso semanal del suspendido;
   - la bienvenida;
   - el inicio de mes en el chat del grupo.

   El banco no está registrado, así que no se menciona.

## Revisado y correcto

- **Reloj:** todos los envíos programados usan el reloj real de Ecuador, nunca el simulado.
- **Duplicados:**
  - Cada aviso tiene su clave única (`receipt_key`) o un control por día.
  - Repetir una corrida, reiniciar el backend o desplegar a mitad de un envío no duplica mensajes.
  - Un comprobante reenviado se descarta solo.
- **Suspendidos y liquidados:**
  - No reciben recordatorios, bienvenida ni atrasos.
  - Sí reciben el aviso semanal de su deuda.
  - Siguen recibiendo cumpleaños.
- **1 de enero:**
  - Quien recibe la bienvenida no recibe además el recordatorio.
  - El saludo en el chat del grupo espera a que salgan los mensajes privados.
  - Volumen estimado: unos 60 mensajes (bienvenida + PDF de 27 socios y el chat), dentro del tope de 100.
- **Avisos al administrador:** pasan por el canal de administración (PR #107) o, si no hay canal, por su privado.
- **Números desconocidos:** un número que no es de ningún socio no recibe respuesta, a propósito, para no filtrar información.
