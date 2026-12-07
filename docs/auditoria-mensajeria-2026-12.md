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

## Pendiente: necesita una decisión

Ordenado de mayor a menor impacto.

1. **Un código de acceso puede llegar vencido.**
   - **Qué pasa:** la cola envía como máximo 100 mensajes al día. Cuando se llega a ese tope, todo lo demás se aplaza al día siguiente a las 9:00, también los códigos de activación y recuperación, que vencen en 15 minutos. El socio recibe al otro día un código que ya no sirve.
   - **Propuesta:** que los códigos no cuenten para el tope, porque ya tienen su propio límite de 40 al día; o, si se llegó al tope, cancelarlos en vez de aplazarlos.
   - **Riesgo:** más alto los días de mucho envío (1 de enero, días de pago).

2. **No hay horario nocturno en la cola.**
   - **Qué pasa:** la cola no mira la hora. Los envíos programados empiezan de día, pero un reintento (espera hasta 1 h), una corrida que se recupera tarde, o una cola larga que empieza a las 19:55 pueden mandar recordatorios después de las 20:00.
   - **Propuesta:** que lo de prioridad normal no salga entre 20:00 y 8:00 y quede para las 8:00. Las respuestas a comprobantes y los códigos seguirían saliendo al momento.

3. **El grupo de un ciclo cerrado sigue cobrando.**
   - **Qué pasa:** los recordatorios y avisos de multa no miran el `cycle_year`. Desde enero, el grupo 2026 seguirá avisando todos los días de pago a quien le quede algo pendiente, y la multa diaria crece sin fin.
   - **Decisión:** ¿se apagan al aprobar el cierre del 2026, al terminar diciembre, o siguen hasta que se cobre?

4. **Un mismo teléfono puede recibir dos recordatorios.** *Verificar en producción.*
   - **Qué pasa:** el recordatorio diario agrupa por persona, no por número de teléfono. Pasa en dos casos:
     - un socio con avisos «a los dos» que comparte número con su jefe;
     - dos socios con avisos propios que usan el mismo celular.
   - En esos casos llegan dos mensajes al mismo teléfono. Los demás avisos (bienvenida, atrasos, préstamos…) ya usan la regla única de `messaging/recipients.ts`, que manda uno solo.
   - **Propuesta:** unir el recordatorio por número, como los demás.

5. **Dos montos distintos para la deuda de un suspendido.**
   - **Qué pasa:** el recordatorio de los lunes solo suma el capital de préstamo pendiente. La confirmación de pago suma todo lo que debe (cuotas, multas…). Si al suspender no se borraron sus cuotas, los dos mensajes dan totales distintos.
   - **Propuesta:** que los dos sumen lo mismo.

6. **Con el registro automático apagado, unos comprobantes reciben respuesta y otros no.**
   - **Qué pasa:** depende del orden de las comprobaciones. Si la asignación es dudosa, el socio recibe «en revisión». Si es clara, no recibe nada.
   - **Impacto hoy:** ninguno, porque los dos grupos lo tienen encendido. Importa si alguno se apaga.

7. **«Comprobante en revisión» no dice de qué grupo es.**
   - **Qué pasa:** es el único aviso de comprobantes sin saludo ni línea «Grupo:». A quien está en dos grupos no le dice a cuál se refiere.

8. **Anular un pago familiar manda varios mensajes.**
   - **Qué pasa:** si se anula un pago que cubría a varias personas, el jefe recibe un mensaje por cada una, con su parte, en vez de uno con el total.

9. **Recordatorios personales hasta las 23:00.**
   - **Qué pasa:** salen cada hora de 9:00 a 23:00. Solo los recibe quien usa la gestión personal.
   - **Decisión:** ¿cortarlos a las 20:00 como los demás?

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
