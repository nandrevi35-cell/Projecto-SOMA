# Arranque del ciclo 2027

Plan para dejar funcionando el grupo 2027 y avisar a los socios. Escrito el 2026-12-05.

Qué cubre (acordado con el usuario):

- **Grupo 2027 listo**: crearlo, configurarlo, sumar a los socios, generar las cuotas y encender los avisos.
- **Comunicación a los socios**: qué se les dice, cuándo y por dónde.

**Cómo pasan los socios:** cada uno confirma si sigue. Solo entra al grupo 2027 quien confirma.

**Fuera de este plan:** el cierre de diciembre de 2026 y sus entregas. Se hacen en paralelo desde
«Cierre del ciclo» del grupo 2026 (`docs/cierre-anual-entregas-y-comunicacion.md`).

Las fechas son tentativas. Lo único fijo es que todo esté listo **antes del primer vencimiento de enero**
(día 12 de enero, según la configuración del grupo).

## Revisión en producción del 2026-12-06 (noche, solo lectura)

Comprobado por SSH contra `SOMAdb` y n8n. Varios pasos se adelantaron al plan:

| Qué | Estado el 6 dic | Según el plan |
|---|---|---|
| Socios | **28 activos**: 27 personas y SOMA. 8 tienen responsable con aviso distinto de «own» y 6 tienen aval. **21 siguen activos también en el grupo 2026** | Paso 6 (28–29 dic) — adelantado |
| Valores del año | **Creados el 5 dic** (19:50–19:58): 308 cuotas (28 × ene–nov, sin diciembre), 312 de gestión (26 × 12: no la pagan SOMA ni la cuenta del administrador) y 28 agasajos. Todo vence el 12 a las 23:59 de Ecuador; el agasajo, el 12/04 | Paso 6 — adelantado |
| Días de recordatorio | **1 y 12** (cambiado el 5 dic, 19:49) | ✅ |
| Avisos | Encendidos y **reales desde el 8 dic** (sin «Solo vista previa»), aviso de multa cada 2 días. Chat del grupo y propuestas de préstamo también reales | Hecho: no hay pasos 7 y 9 |
| Bienvenida por WhatsApp | **Encendida.** PDF cargado (5 dic, 499 KB). Sale el 1 de enero desde las 8:30 a los 28 | ✅ Paso 8 |
| Cumpleaños | Encendidos | — |
| Meses con atraso | Límite 3 | ✅ |
| Comprobantes automáticos | **Encendidos** (tope 50 al día, sin monto máximo por comprobante) | Paso 9 — adelantado |
| Chat de WhatsApp | Vinculado a un grupo de WhatsApp **nuevo** (no el de 2026); por él solo llegaron los 2 mensajes de vinculación | ✅ |
| Parches de n8n | `chatJid`, verificación y confiabilidad **aplicados** (5 dic). Los scripts de `chatJid` y verificación, corridos sobre el flujo actual, no cambian nada. Ninguna ejecución de n8n con error en 3 días | ✅ Paso 5 |
| Cuentas | **20 de las 27 personas no activaron su cuenta** (`password_set_at` vacío): para entrar a la app tienen que pasar por `/activar` | Paso 3 |

**Consecuencia de haber creado los valores en diciembre.** La regla «el único grupo donde tiene algo por
pagar» (`docs/comprobantes-varios-grupos.md`, punto 5) contaba con que en diciembre el grupo 2027 no tuviera
cargos. Ahora los tiene (pendientes, aunque venzan en enero), así que para los 21 socios que están en los dos
grupos:

- un comprobante de diciembre enviado **por privado** y sin el año en el texto hace que SOMA le pregunte
  «¿Para qué grupo es este pago?»;
- uno enviado **dentro del chat vinculado al 2027** se asigna al 2027 y, con los comprobantes automáticos
  encendidos, puede pagar la cuota de enero en vez de la de diciembre de 2026.

Las cuotas de diciembre de 2026 vencen el 15 (33 cargos pendientes el 6 dic). Ver «Riesgos».

## Cómo estaba el 2026-12-05 (revisado en producción, solo lectura)

- **Migraciones al día:** 70 de 70. La de avisos personales se renumeró a `1789140000000` (PR #77) y quedó
  aplicada.
- **El grupo 2027 ya existe:** «Grupo de Ahorro y Crédito 2027», creado el 3 de diciembre. Tiene las bolsas de
  capital encendidas y el límite de meses con atraso en 3.
- **Configuración cargada:**
  - cuota de $20 con «Sin cuota en diciembre»;
  - agasajo de $20 en 4 meses;
  - gestión de $0,50;
  - préstamos al 5 %, hasta $700;
  - actividades encendidas;
  - todo vence el **12** (decisión administrativa del 5 dic; antes era el 15);
  - misma cuenta receptora que en 2026.
- **Socios:** 2 activos, y los dos siguen también en el grupo 2026, que tiene 23 activos. No hay SOMA ni familias
  cargadas.
- **Cuotas y préstamos:** ninguno todavía.
- **Avisos:** encendidos en «Solo vista previa» (aviso de multa cada 2 días). ⚠️ Los días de recordatorio
  siguen en **1 y 15**: hay que cambiarlos a **1 y 12** en la pestaña Avisos (quitar el 15, poner el 12).
  Con el 15, el recordatorio llegaría cuando la cuota ya venció y el primer aviso de multa saldría el 14 en
  vez del 13. Sin cuotas no hay nada que avisar.
- **Hecho el 5 de diciembre** (decidido con el usuario):
  - multa del agasajo igual que la cuota (12,5 % el día 13 y 2,5 % por día), como en 2026;
  - multa de préstamos: 50 % del interés el día 13 y **5 %** por día, como dice el reglamento 2026
    (en 2026 SOMA cobró 2,5 %);
  - actividades extra con multa (12,5 % + 2,5 %), aunque el reglamento 2026 decía que no;
  - ahorro extra encendido: mínimo $20, hasta noviembre;
  - premios: 5 % de los intereses, sujeto a cambios;
  - el chat de WhatsApp del grupo ya está vinculado;
  - **todos los pagos vencen el día 12** (cuota, gestión, agasajo y préstamos). Revisado en producción: los
    cuatro tienen el día de pago en 12, y el corte de los retiros del ahorro extra lo toma de ahí.
- **Después:** SOMA como socio.
- **Bienvenida por WhatsApp** (desplegada el 5 dic, PR #81; migración aplicada y PDF cargado, **falta encenderla**): el **1 de enero desde las 8:30** cada socio
  con cuotas recibe **2 mensajes**: la bienvenida con lo que tiene por pagar y, justo después, el PDF
  «SOMA - Ficha y reglamento del ciclo 2027» (ficha y reglamento en un solo archivo). Ese día **no** recibe
  además el recordatorio del día 1, porque la bienvenida ya trae sus valores (decidido el 5 dic, para no
  pasar el tope de 100 mensajes diarios del número de SOMA). Quien entra después del 1 de enero recibe los 2
  mensajes apenas se le asignan sus cuotas.
- **Socios que entran tarde** (desplegado el 5 dic): al agregar un socio a un grupo que ya
  tiene cuotas, se abre «Cuotas del socio nuevo» con lo mismo que tienen los demás. Se puede quitar el
  agasajo o cualquier mes de gestión o de cuota antes de asignar.

## Quién hace qué

| Quién | Qué hace |
|---|---|
| **Administración** (tú) | Decide los valores, escribe a los socios, termina de configurar el grupo y enciende los avisos. |
| **Sesión técnica** (Claude, solo con tu permiso) | Aplica el parche de n8n y hace las comprobaciones en el servidor. Nunca toca producción sin que lo pidas. |
| **Socios** | Confirman si siguen, se registran o activan su cuenta e instalan la app. |

## Línea de tiempo

| Fecha | Paso | Quién |
|---|---|---|
| ✅ 5 dic | **0.** Migraciones de los PR #74–#77 aplicadas en producción | Hecho |
| lun 7 dic | **1.** Mensaje 1 a los socios: «¿Sigues en el nuevo ciclo?» (respuesta hasta el 18 dic) | Administración |
| 7 – 11 dic | **2.** Cerrar lo que falta decidir: ahorro extra, premios y multa del agasajo | Administración |
| 8 – 18 dic | **3.** Juntar las respuestas. Los socios nuevos se registran y quien tenga la cuenta pendiente la activa | Administración y socios |
| ✅ 3 dic, y hasta el 16 dic | **4.** Grupo creado y casi configurado; cargar lo decidido en el paso 2 | Administración |
| vie 18 dic | Fin del plazo para confirmar | Socios |
| ✅ 5 dic | **5.** Parche de n8n para el grupo de WhatsApp (`chatJid`), verificado el 6 dic | Hecho |
| ✅ 5 dic (adelantado) | **6.** Sumar a los confirmados, armar las familias y SOMA, y generar las cuotas del año. Falta revisar la matriz | Administración |
| mar 29 dic | **7.** Probar los avisos en «Solo vista previa» | Administración |
| ✅ 5 dic | **8.** Desplegado, migración aplicada, PDF cargado y «Bienvenida por WhatsApp» encendida | Hecho |
| vie 1 ene, desde 8:30 | Bienvenida + PDF a cada socio, de a uno por la cola (≈ 1 h 30 con 40 socios) | SOMA |
| 1 – 15 ene | Socios que entran tarde: «Cuotas del socio nuevo» al agregarlos, y su bienvenida | Administración |
| sáb 2 – lun 4 ene | **9.** Apagar «Solo vista previa» (el chat ya está vinculado y los comprobantes automáticos, encendidos) | Administración |
| primeras 2 semanas de enero | **10.** Revisar cada día Revisar Pagos, avisos y solicitudes de préstamo | Administración |
| mediados de enero | Mensaje 3 a los socios (opcional): guía corta con pantallas reales | Administración |

## Los pasos en detalle

### 0. Migraciones (hecho el 5 dic)

Las migraciones de los PR #74, #75 y #76 están aplicadas. Dos tenían el mismo número (`1789120000000`) y el
orden quedó trabado; el PR #77 renumeró la de avisos personales a `1789140000000` y se aplicó. Hoy
`pgmigrations` tiene 70 filas, igual a los 70 archivos. Con eso ya se puede sumar a SOMA como socio y
elegir el grupo de los comprobantes.

### 1. Mensaje 1: «¿Sigues?»

Por el grupo de WhatsApp actual y, para quien no responda, por privado. El texto está abajo, en
«Comunicación». Lleva la lista en una hoja: nombre, «sigue / no sigue / sin respuesta» y si cambia de
teléfono. **La app no tiene una función para confirmar**; esta lista es la fuente para el paso 6.

### 2. Decisiones de configuración

Casi todo está cargado en el grupo 2027. La tabla compara con 2026; lo marcado con ⚠️ falta decidir o revisar.

| Tema | Grupo 2027 hoy | Grupo 2026 | Qué hacer |
|---|---|---|---|
| Cuota mensual | $20, vence el 12, sin cuota en diciembre | igual | — |
| Multa de la cuota | 12,5 % y 2,5 % por día | igual | — |
| Agasajo | $20 en 4 meses, vence el 12 de abril | $20 en 5 meses | — |
| Multa del agasajo | 12,5 % y 2,5 % por día (corregida el 5 dic; antes daba $0) | 12,5 % y 2,5 % por día | — |
| Gestión | $0,50 al mes (SOMA no la paga) | igual | — |
| Préstamos | 5 %, hasta $700, vence el 12 | 5 %, hasta $600 | — |
| Multa de préstamos | 50 % y 5 % por día | 50 % y 2,5 % por día | Confirmado: 5 %, como el reglamento |
| Actividades | Encendidas, misma multa que la cuota | igual | — |
| Bolsas de capital | Encendidas. **Quedan fijas con el primer préstamo, actividad o depósito** | no tenía | — |
| Ahorro extra | Encendido: mínimo $20, hasta noviembre | no existía | — |
| Normas del año | 65 %, 10 % y 50 % | igual | — |
| Premios por desempeño | 5 % de los intereses, sujeto a cambios | no existía | Se puede cambiar hasta aprobar el cierre |
| Meses con atraso | 3 | apagado | — |
| ⚠️ SOMA como socio | No está | — | Sí ahorra; se agrega más adelante con su responsable |
| Cuenta receptora | La misma de 2026 | — | — |
| Chat de WhatsApp | Vinculado al grupo 2027 | — | — |

Los porcentajes se pueden cambiar hasta aprobar el cierre de diciembre, pero conviene fijarlos ahora: los
premios y las reglas se cuentan a los socios al empezar.

### 3. Cuentas de los socios

- **Socio nuevo:** se registra en `bancasoma.online/registro` y verifica su WhatsApp. La cuenta nace
  activa.
- **Socio con la cuenta pendiente:** entra con su cédula como usuario y como contraseña, y crea la suya al entrar (sin códigos, desde el 15 dic 2026).
- **Socio que cambió de número:** actualizar su teléfono **antes** de sumarlo. Los avisos y los
  comprobantes se reconocen por ese número.

### 4. Terminar la configuración del grupo

El grupo ya está creado (3 dic). Falta cargar lo decidido en el paso 2:

1. Ahorro extra, si se usa.
2. Premios, en Normas del año.
3. La multa del agasajo.
4. Revisar el historial de configuración, que debe mostrar cada cambio.

Los dos socios que ya están en el grupo 2027 siguen también en el 2026 (ver el riesgo «Socios en dos grupos en
diciembre»). No sumar a nadie más hasta el paso 6.

### 5. Parche de n8n

Para que un grupo de WhatsApp se pueda vincular a un grupo de ahorro, n8n tiene que enviar el chat de origen:
`node backend/scripts/n8n-chat-jid.cjs respaldo.json parcheado.json`
(`docs/comprobantes-varios-grupos.md`). El backend que acepta ese campo ya está desplegado.

### 6. Socios, familias, SOMA y cuotas (28–29 dic)

1. Agregar a los confirmados desde Miembros.
2. Familias: responsable de cada dependiente y modo de aviso (solo su teléfono, solo el del responsable o
   ambos). Que exista el responsable **no** redirige los avisos por sí solo.
3. SOMA, si ahorra este año: tarjeta «Sumar a SOMA» y elegir a su responsable.
4. Generar las cuotas del año (Caja → Aportes → Generar). Sale todo el año de una vez y diciembre sin cuota de
   ahorro. Si alguien entra tarde, se vuelve a generar: solo agrega lo que falta y no cambia lo que ya existe.
5. Revisar la matriz anual de Aportes y de Gestión: montos, vencimientos y que nadie falte.

### 7. Avisos en «Solo vista previa» (29 dic)

En Avisos, encender la automatización con «Solo vista previa» y usar «Ejecutar ahora». Revisar quién
recibiría qué, en especial las familias y el responsable de SOMA. No se envía nada.

### 8. Bienvenida automática (1 de enero)

Reemplaza el mensaje 2 escrito a mano: la bienvenida la manda SOMA, a cada socio por separado y con sus
propios valores.

1. **Antes del 31 dic:** ✅ código desplegado y migración `1789150000000_group-welcome-document` aplicada
   (5 dic). ✅ El PDF «SOMA - Ficha y reglamento del ciclo 2027.pdf» está cargado en el grupo 2027: vive en la
   base de datos del servidor (entra en el respaldo diario), nunca en Git, porque lleva la cuenta del grupo y
   el repositorio es público. Se genera en local con
   `SOMA_TITULAR="…" SOMA_CUENTA="…" sh docs/socios/generar-pdf.sh` y queda en `docs/socios/`. Si se corrige,
   se vuelve a subir con «Cambiar» en la tarjeta. **Falta:** en Configuración del grupo 2027 → «Avisos y
   atrasos» → «Bienvenida por WhatsApp», encender el interruptor. No sale nada antes del 1 de enero a las
   8:30. La tarjeta muestra cuántos la recibirán, cuántos aún no tienen cuotas, el PDF y el mensaje tal como
   le llega a un socio.
2. **31 dic, a más tardar:** todas las cuotas asignadas. Quien no tenga cuotas no recibe nada todavía.
3. **1 de enero, 8:30:** SOMA pone en la cola, socio por socio, la bienvenida y su PDF (reloj real de
   Ecuador, de 8:30 a 20:00, una sola vez por socio). La cola los envía **de a uno**, con 20 a 90 segundos
   entre mensaje y mensaje y una pausa de 1 a 3 minutos cada 12: nunca salen todos a la vez. Con 40 socios
   son 80 mensajes, alrededor de hora y media. El tope de la cola es de 100 mensajes al día; lo que pase de
   ahí sale al día siguiente a las 9:00. A quien ya recibió la bienvenida no le sale el recordatorio de las 9:00.
4. **Del 1 al 15 de enero:** al agregar a alguien, se abre «Cuotas del socio nuevo». Al asignarlas, su
   bienvenida sale en ese momento. Si se cierra el modal sin asignar, no recibe nada hasta tener cuotas.
   Quien entra **después del 12 de enero** tendría la cuota de enero ya vencida desde el primer día y con
   multa: en ese caso, quitar enero en el modal o darle otra fecha.

Si el PDF se sube después de que alguien ya recibió la bienvenida, a esa persona le llega solo el PDF, una vez.

Qué dice: lo que vence primero (fecha y total), lo de todo el ciclo por concepto (cuota, gestión, agasajo,
préstamo si tiene), el total, que en diciembre no hay cuota, cómo pagar, el ahorro extra y el enlace a la
app. Si el socio recibe los avisos por su responsable de familia, le llega a esa persona (`own`,
`head_only` o `both`, como los recordatorios).

### 9. Encender todo (2–4 ene)

1. Desde el número de la administración, escribir `vincular 2027` **dentro** del chat de WhatsApp del grupo
   nuevo. Si se sigue usando el mismo chat de 2026, no conviene vincularlo: mandaría al 2027 los últimos pagos
   del 2026. SOMA confirma por privado. En Configuración → «Grupo de WhatsApp» se ve vinculado.
2. Encender la asignación automática de comprobantes.
3. Apagar «Solo vista previa». Desde ahí salen los recordatorios reales a las 9:00.

### 10. Primeras dos semanas

- **Revisar Pagos** cada día: comprobantes sin socio o de alguien que está en los dos grupos.
- **Solicitudes de préstamo**: las cuotas empiezan el mes siguiente, así que un préstamo de enero se paga de
  febrero a diciembre. Cada préstamo se financia con las bolsas al crearlo.
- **Pestaña Capital**: el Fondo SOMA puede quedar en negativo los primeros meses si se presta más de lo que
  está libre. Es normal y se corrige solo con las cuotas.

## Comunicación a los socios

Reglas para todo texto a socios: lenguaje simple, sin jerga, **sin decir el año**, sin porcentajes y sin
hablar de pérdidas ni de préstamos que no se pagan. Si se muestra la app, con **pantallas reales**
(capturas), no dibujos.

| # | Cuándo | Por dónde | Para qué |
|---|---|---|---|
| 1 | 7 dic | Grupo de WhatsApp actual y por privado a quien no responda | Saber quién sigue |
| 2 | 1 ene, 8:30 | Automático, a cada socio por WhatsApp | Bienvenida con sus valores (paso 8). El borrador de abajo queda para el chat del grupo, si se quiere |
| 3 | mediados de enero (opcional) | Chat del grupo | Guía corta de la app con capturas reales |
| — | desde enero | Automático, por SOMA | Recordatorios, confirmación de pagos, plan de préstamo, meses con atraso |

### Mensaje 1 (borrador)

> ¡Hola a todos! 🌱 Se viene un nuevo ciclo de ahorro y queremos saber con quién contamos.
>
> Respóndeme por aquí o por privado antes del **viernes 18 de diciembre**:
> ✅ *Sigo*, o ❌ *Esta vez no*.
>
> Si cambiaste de número de celular, avísame también, porque los recordatorios y los comprobantes
> llegan a ese número.
>
> ¿Conoces a alguien que quiera unirse? Que se registre en bancasoma.online/registro y me avise.

### Mensaje 2 (borrador)

Los valores entre corchetes salen de las decisiones del paso 2.

> ¡Bienvenidos al nuevo ciclo! 🎉 Ya están todos en SOMA. Esto es lo que necesitas saber:
>
> 💵 *Tu cuota:* [monto] cada mes, hasta el día [día]. En diciembre no hay cuota: es el mes en que se
> entrega lo ahorrado.
> 🎁 *Agasajo:* [monto], hasta el [fecha].
> 📲 *Cómo pagar:* transfiere y envía la foto del comprobante a este número. SOMA lo registra y te
> confirma.
> 🌱 *Ahorro extra (nuevo):* si quieres ahorrar más, desde [mínimo], envía el comprobante y escribe
> «ahorro extra». Ese dinero también trabaja para ti y puedes pedir retirarlo.
> 🤝 *Préstamos:* ahora los pides desde la app, en Inicio. Te avisamos por aquí cuando se aprueben.
> 📅 *Puntualidad:* paga a tiempo. Si llegas a [3] meses con atraso en el año, la administración revisa tu
> caso y puede suspender tu participación. La app te muestra cuántos llevas.
> 📱 *La app:* instálala desde bancasoma.online/descargar. Ahí ves cuánto debes, cuánto llevas ahorrado y
> tu préstamo.
>
> ¿Primera vez? Entra con tu cédula como usuario y como contraseña. ¿Olvidaste tu contraseña? Recupérala en bancasoma.online/recuperar con un código por WhatsApp.

Si este año hay premios, se agrega una línea sin porcentajes, por ejemplo: «🏆 *Premios:* al final del ciclo
habrá premios para quienes mejor cumplan».

### Mensaje 3 (opcional)

Tres o cuatro capturas reales del panel del socio: Inicio (cuánto debo y cuánto llevo), Pagos, Préstamo y
«Mi capital trabajando». Cada una con una frase. Se toman con datos de prueba (`backend/scripts/seed-capital-demo.ts`),
nunca con datos reales de socios.

## Riesgos

| Riesgo | Qué pasa | Cómo evitarlo |
|---|---|---|
| **Socios en dos grupos en diciembre** | Mientras un socio esté en los dos grupos y los dos tengan cargos pendientes, SOMA le pregunta «¿Para qué grupo es este pago?» en cada comprobante privado sin el año. **Desde el 5 dic pasa con 21 socios**, porque ya se crearon los valores del 2027. Un comprobante enviado en el chat vinculado al 2027 va al 2027 | Avisar a los 21 que manden los pagos de diciembre por privado y respondan «2026» a la pregunta (o escriban «diciembre 2026»), no en el chat del grupo nuevo. Revisar Pagos a diario hasta el 15 dic |
| **Agasajo sin multa por accidente** | Con el tipo escalonado y sin porcentajes, la multa del agasajo da $0 | Decidirlo en el paso 2 y dejarlo explícito |
| **Avisos de meses con atraso sin interruptor** | El aviso de «mes con atraso» sale a las 8:45 aunque los recordatorios del grupo estén apagados, apenas una cuota se vence sin pagar | Encender los recordatorios (paso 9) antes del primer vencimiento. Si algo se atrasa, poner el límite en 0 hasta tenerlo listo |
| **Premios en 0 %** | Si no se fija, no hay fondo de premios en diciembre | Decidirlo en el paso 2 |
| **Bolsas de capital fijas** | Con el primer préstamo, actividad o depósito ya no se pueden apagar | Confirmar que estén encendidas antes del paso 9 |
| **Días de aviso en 1 y 15** | Con el pago el 12, el recordatorio del 15 llega con la cuota ya vencida y el primer aviso de multa sale el 14 | Cambiarlos a 1 y 12 en la pestaña Avisos antes del paso 9 |
| **Socio que entra después del 12 de enero** | Se le copia la cuota de enero con vencimiento el 12: nace atrasada y con multa | Quitar enero en «Cuotas del socio nuevo» |
| **Socios sin confirmar el 18 dic** | La lista queda incompleta | Pueden entrar después: se agregan y se vuelven a generar las cuotas, sin tocar las de los demás |
| **Número de celular cambiado** | Los avisos van a un número viejo y los comprobantes quedan sin socio | Preguntarlo en el mensaje 1 y actualizarlo antes del paso 6 |
| **Parche de n8n sin aplicar** | `vincular 2027` no hace nada y el chat no ayuda a elegir el grupo | Paso 5 antes del 28 dic. Sin el parche funciona igual: SOMA pregunta por WhatsApp |
| **Comprobantes en automático desde el primer día** | Un error de configuración (cuenta receptora, montos) registraría pagos equivocados | Revisar Revisar Pagos a diario las primeras dos semanas |

## Lista de control

Revisada en producción el 6 dic (noche).

- [x] Migraciones al día en producción (79/79, 6 dic)
- [x] Grupo 2027 creado y con su configuración base (3 dic)
- [x] Día de pago 12 en cuota, gestión, agasajo y préstamos (5 dic)
- [x] Días de recordatorio en 1 y 12 (pestaña Avisos, 5 dic)
- [ ] Mensaje 1 enviado; lista de quién sigue cerrada (no se puede comprobar en el servidor; ya hay 27 personas en el grupo)
- [x] Ahorro extra, premios, multa del agasajo y SOMA decididos y cargados (5 dic)
- [x] Parche de n8n aplicado (5 dic; verificado el 6 dic)
- [x] Socios, familias y SOMA cargados (28, 5 dic)
- [x] Cuotas del año generadas (5 dic). Falta revisarlas en la matriz
- [ ] Avisos probados en «Solo vista previa» con «Ejecutar ahora» (hasta el 6 dic las corridas evaluaban 0 socios)
- [x] Bienvenida desplegada, migración aplicada y PDF cargado (5 dic)
- [x] Bienvenida encendida antes del 31 dic
- [x] Chat vinculado (grupo de WhatsApp nuevo) y comprobantes automáticos encendidos
- [x] Avisos reales encendidos (sin «Solo vista previa»), junto con el chat del grupo y las propuestas de préstamo: hecho el 8 dic
- [ ] Las 20 personas con la cuenta pendiente, activadas en `/activar`

## Aviso del cambio al día 12 en la bienvenida (2026-12-06)

La bienvenida del 1 de enero agrega una línea destacada, justo después del saludo, a quien estuvo en el ciclo 2026:

> *Cambio importante:* desde este ciclo, todos los pagos se hacen hasta el *día 12* de cada mes (antes era hasta el 15). Si pagas después de ese día, se cobra multa.

El día anterior se lee del grupo del ciclo anterior en el que estuvo cada socio (`fees.paymentDayOfMonth`). Los socios nuevos no reciben la línea, porque nunca pagaron el 15.

## Bienvenida más corta y con el agasajo (2026-12-06)

Pedido del usuario después de recibir la prueba:
- **El agasajo se pide desde enero, dentro del mismo bloque y del total** (si fuera aparte, parecería que no importa): «*Para el 12/01/2027:* $40.50 · Cuota mensual $20.00 · Cuota de gestión $0.50 · Agasajo $20.00», y debajo «Si no puedes pagar el agasajo en enero, puedes hacerlo en febrero, marzo o, a más tardar, el 12/04/2027.». En el mensaje familiar, cada persona con su total y de qué se compone. Antes no aparecía, porque solo se mostraba lo que vence en enero.
- **No repetir lo del PDF.** Si el grupo tiene cargado el PDF de ficha y reglamento, el texto ya no lleva los valores de todo el año, lo de diciembre ni el ahorro extra. Dice que la ficha llega enseguida. Sin PDF, el resumen del año se mantiene.

