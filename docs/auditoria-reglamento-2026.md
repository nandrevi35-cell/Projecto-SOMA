# Auditoría de la metodología de SOMA frente al reglamento 2026

**Fecha de revisión:** 5 de octubre de 2026, Ecuador.

**Grupo revisado:** Grupo de ahorro y crédito 2026.

**Código revisado:** `08372e35fcf5d96679f83e10b10d3945ab1045b6`.

**Documento de referencia:** `2026.- Reglamento interno grupo de ahorro y credito.pdf`, 6 páginas, proporcionado por el administrador. SHA-256: `e93586319edfc1236f4fd9185ec28f367bef3b1c9d86b751eb89496521629f34`.

> **Resolución (2026-10-27):** la administración confirmó que la metodología de reparto de intereses que aplica SOMA (atribución por aportes de cuotas y agasajo y mínimo del 65 % sobre la atribución individual, ver `AGENTS.md`) es **la correcta y no debe modificarse**. Las divergencias de reparto descritas abajo frente al PDF no son defectos. El vencimiento del agasajo 2026 en mayo también responde a un aplazamiento acordado por el grupo (H1).

## 1. Dictamen

**SOMA no se adapta íntegramente al reglamento entregado.** Los importes ordinarios, la tasa de préstamo y varias fórmulas de multa coinciden. Sin embargo, la metodología del reparto anual es distinta y cambia tanto la elegibilidad como el dinero asignado a cada socio. También hay diferencias comprobadas en el vencimiento del agasajo y el recargo diario de préstamos.

El reglamento exige un reparto base igual entre miembros activos y un mínimo del 65% de esa base. SOMA atribuye primero el interés según los aportes históricos de ahorro y agasajo; después exige el 65% de la atribución individual. Esta metodología está expresamente descrita en `AGENTS.md`: existe un conflicto entre la metodología vigente del proyecto y el documento ahora aportado. No se trata únicamente de una etiqueta equivocada en la pantalla.

La auditoría comprende los **33 artículos**, el motor de cálculo, los flujos de cierre/suspensión/retiro, la configuración y agregados reales de producción. Los hallazgos distinguen lo implementado de lo efectivamente registrado. No se modificaron reglas, cargos, pagos, estados de socios ni saldos durante la revisión.

## 2. Método, evidencia y límites

Se leyó el PDF completo y se comprobó visualmente su ejemplo de la página 5. Se revisaron servicios de grupos, préstamos, multas, actividades, reparto y cierre, además de sus pantallas y pruebas relacionadas. La consulta a PostgreSQL se ejecutó dentro de una transacción `READ ONLY`; se recogieron configuraciones y agregados sin incluir identidades de socios en este informe.

Se ejecutaron siete suites relacionadas: **84 pruebas aprobadas**, y la compilación del backend terminó correctamente. Se reprodujeron escenarios con miembros ficticios usando el cálculo real. El script de la sección 8 permite repetirlos directamente sobre el código fuente. Que pasen las pruebas acredita consistencia con la implementación existente; no acredita cumplimiento del reglamento.

No se aportaron actas que modifiquen el PDF, autorizaciones de excepciones, fechas reales de ingreso anteriores al registro informático ni decisiones sobre cláusulas ambiguas. No se verificó individualmente cada comprobante o cada multa histórica. Por ello, este documento identifica divergencias de metodología y configuración, pero **no cuantifica un perjuicio total ni atribuye responsabilidad a personas**.

### Fuentes técnicas

Los enlaces apuntan a los archivos revisados. Las líneas indicadas corresponden a la revisión auditada.

| Ref. | Fuente | Evidencia principal |
| --- | --- | --- |
| E1 | [group-config.ts](../backend/src/groups/group-config.ts), líneas 93–153 | Ciclo, importes, fechas y generación de aportes. |
| E2 | [groups.service.ts](../backend/src/groups/groups.service.ts), líneas 235–240, 344–355, 477–515 y 534–566 | Eliminación de vínculo, reglas anuales, suspensión manual y cargos. |
| E3 | [loans.service.ts](../backend/src/loans/loans.service.ts), líneas 19–110 y 378–453; [loan-math.ts](../backend/src/charges/loan-math.ts) | Tasa, cronograma, elegibilidad y liquidez. |
| E4 | [fine-utils.ts](../backend/src/notifications/fine-utils.ts), líneas 42–61 y 64–142 | Bases, conceptos sancionables, días y porcentajes. |
| E5 | [interest-distribution-calculator.ts](../backend/src/charges/interest-distribution-calculator.ts), líneas 38–209 | Atribución, umbral, bono, excedentes y suspensión. |
| E6 | [charges-reports.service.ts](../backend/src/charges/charges-reports.service.ts), líneas 807–1089 | Miembros incluidos, origen del interés y simulaciones. |
| E7 | [annual-closeout.service.ts](../backend/src/charges/annual-closeout.service.ts), líneas 105–191, 404–433 y 648–676 | Deudas informativas, importes pagaderos, fecha de aprobación y caja. |
| E8 | [charges-suspension.service.ts](../backend/src/charges/charges-suspension.service.ts), líneas 63–150 | Compensación de deudas con ahorro; fuentes y prioridad. |
| E9 | [extra-activities.service.ts](../backend/src/extra-activities/extra-activities.service.ts), líneas 10–90 | Participantes, inversión y cargos de actividades. |
| E10 | [annual-policy.ts](../backend/src/groups/annual-policy.ts); migraciones [política anual](../backend/migrations/1787700000000_annual-policy.ts) y [bloqueo al cierre](../backend/migrations/1787800000000_annual-policy-until-closeout.ts) | Valores 65/10/50, trazabilidad y protección del cierre aprobado. |
| E11 | Consulta agregada de producción, 05/10/2026 | Configuración e historial de cargos, tasas, estados y ajustes resumidos abajo. |

## 3. Lo comprobado en el grupo real

Hay **26 miembros: 23 activos y 3 suspendidos**. Los préstamos registrados son **43**, todos con tasa mensual del **5%**. No existen registros de cierre anual ni actividades complementarias en este grupo al momento de la consulta.

| Concepto | Reglamento | Producción | Evaluación |
| --- | --- | --- | --- |
| Ciclo | Enero–diciembre de 2026 | `cycle_year = 2026` | Coincide. |
| Ahorro | $20 mensuales, día 15 | 292 cargos de $20, períodos enero–diciembre, vencimiento día 15 | Coinciden importe y calendario de los cargos existentes. |
| Agasajo | $20, hasta 15/02/2026 | 24 cargos de $20 con vencimiento **15/05/2026**; configuración `months = 5` | **No coincide el vencimiento.** |
| Administración | $0,50 mensuales | 312 cargos de $0,50 | Coincide importe y periodicidad. |
| Préstamos | 5% mensual sobre capital prestado; día 15 | 43 préstamos al 5%; cargos revisados con día 15 en Ecuador | Coinciden tasa y día. |
| Multa ahorro/agasajo | 12,5% inicial y 2,5% diario desde día 17 | Ambos módulos y reglas históricas revisadas: 12,5% y 2,5% | Coinciden porcentajes; el agasajo parte de una fecha incorrecta. |
| Multa préstamo | 50% del interés mensual el día 16; **5% diario** desde día 17 | Inicial 50%; diario **2,5%**, también en las reglas de 118 cargos históricos de préstamo | **No coincide el recargo diario.** |
| Actividades opcionales | Fuera del régimen de incumplimientos obligatorios | Módulo configurado con multas 12,5% y 2,5%; actualmente sin actividades registradas | Configuración incompatible con tratarlas fuera de ese régimen; no se comprobó un cobro real. |
| Política anual | 65%, bono 10%, suspensión según antigüedad | Porcentajes 65/10/50, reglas aún desbloqueadas | Coinciden números; difieren base y condiciones. |
| Ajustes de simulación | Sin regla expresa que sustituya intereses reales por hipótesis | Un ajuste de −$323,64 a cobrado y otro de −$323,64 a proyectado | Debe distinguirse simulación de ajuste contable autorizado antes del cierre. |

Hay 17 cargos administrativos pendientes o parciales hasta octubre, con saldo agregado de **$8,50**. Hay 31 traspasos internos a administración por **$15,50**: demuestran que el sistema permite compensarla, pero no acreditan la prioridad «interés primero, ahorro después».

Estos conteos no prueban por sí solos cuotas faltantes: las suspensiones, altas y acciones previas pueden explicar diferencias entre conceptos. No se considera incumplimiento una diferencia de cantidad sin reconstruir cada expediente.

## 4. Matriz completa del reglamento

**Cumple:** comportamiento y configuración revisados compatibles. **Parcial:** cumple una parte y falta otra. **No cumple:** diferencia demostrable. **No verificable:** depende de decisiones o hechos no aportados. **Requiere aclaración:** el documento no define suficientemente el cálculo o contiene una inconsistencia.

| Art. / pág. | Exigencia | Estado | Resultado y evidencia |
| --- | --- | --- | --- |
| 1 / 1 | Ciclo enero–diciembre 2026 | Parcial | Año y cargos ordinarios delimitados correctamente (E1/E6/E11). Puede aprobarse el cierre desde el 1 de diciembre y congelar cobros antes de terminar el año (E7). Véase H10. |
| 2 / 1 | Permanencia implica aceptación | No verificable | Es una aceptación implícita; no exige firma electrónica. No se aportó evidencia de comunicación a los miembros. No hay un registro específico de aceptación de esta versión del reglamento. |
| 3 / 1 | Ahorro $20 mensual, hasta el 15 a las 23:59 | Cumple | Importe y día de cargos existentes correctos. El generador y motor de atraso emplean fin de día de Ecuador (E1/E4/E11). La generación requiere acción administrativa; no se afirma que todo cargo obligatorio histórico esté completo. |
| 4 / 1 | Agasajo $20 hasta 15 de febrero; cambios del importe por decisión del grupo | No cumple | Los 24 cargos existentes vencen el 15 de mayo. El importe es correcto. No se aportaron actas que autoricen cambios (E1/E11). H1. |
| 5 / 1 | Administración $0,50 mensual para operación | Parcial | Importe y periodicidad coinciden. El sistema separa administración al calcular caja prestable; el destino efectivo de todo gasto operativo requiere revisión documental (E1/E3/E11). |
| 6 / 2 | Préstamos a miembros según capital disponible | Parcial | Valida membresía y estado; la interfaz consulta liquidez. El servidor no comprueba ni reserva caja al crear el préstamo (E3). H8. |
| 7 / 2 | 5% mensual sobre capital prestado | Cumple | Fórmula sobre capital original y 43 préstamos al 5%. La API exige la tasa configurada (E3/E11). |
| 8 / 2 | Obligaciones de préstamo hasta el 15 a las 23:59 | Cumple | Cronograma generado al fin del día de Ecuador y vencimientos revisados en día 15 (E1/E3/E11). La correcta clasificación de capital vencido se evalúa aparte en art. 14. |
| 9 / 2 | Confianza, parentesco/afinidad/recomendación y alertas preventivas | Parcial | Hay vínculos familiares directos; no se identificó un modelo completo de relaciones ni alertas de riesgo que modifiquen evaluación/topes. No se comprobó sanción automática a familiares al día. La cláusula habilita medidas preventivas, no obliga a sancionar (E2/E3). |
| 10 / 2 | Actividades aprobadas por el grupo | Parcial | Hay creación administrativa y participantes seleccionados. No se registra una aprobación colectiva específica. No hay actividades reales para verificar su autorización (E9/E11). |
| 11 / 2–3 | Participación voluntaria; no participar sin multas/incumplimientos | Parcial | Los no asignados no reciben cargos. La asignación la hace administración, sin aceptación individual registrada. El módulo usa el mismo motor de multas de obligaciones; debe separarse del régimen del art. 28. No hubo actividad real que permita acreditar una sanción (E4/E9/E11). |
| 12 / 3 | Ganancias solo para participantes de cada actividad | No cumple | Se identifican participantes, pero no hay un flujo que registre el derecho y entregue las ganancias por actividad (E9). Capacidad pendiente, sin reparto real observado. H7. |
| 13 / 3 | Ganancias iguales entre participantes, registradas separadamente | No cumple | Existen cargos separados, pero falta calcular, distribuir y registrar beneficios en partes iguales. La vista de margen de asignaciones no equivale a utilidad cobrada ni reparto (E9/E6). H7. |
| 14 / 3 | Pago obligatorio fuera de plazo constituye incumplimiento | Parcial | Se detecta atraso en ahorro, agasajo e interés. El helper compartido excluye `loan_capital`; no representa todos los incumplimientos de préstamo ni un registro anual de eventos (E4). H5. |
| 15 / 3 | Multa 12,5% día 16 + 2,5% diario desde el 17 | Parcial | Fórmula, porcentajes y frontera temporal correctos para ahorro. Agasajo usa la misma fórmula, pero aplicada desde mayo. Pagos parciales requieren acordar cómo conservar la base de multas ya devengadas (E4/E11). H1. |
| 16 / 3 | Préstamo: 50% inicial + 5% diario del interés mensual | No cumple | Diario real/configurado/histórico 2,5%. Además, la base del préstamo combinado y la del interés separado difieren cuando hay pagos parciales (E4/E11). H2. |
| 17 / 3 | Multas al fondo común y al agasajo; fuera del interés repartible | Parcial | Se excluyen multas del interés de préstamo y se reflejan en fondos. No se identificó una reserva o destino obligatorio que las vincule al presupuesto final del agasajo (E6/E7). H9. |
| 18 / 4 | Administración sin multas ni intereses | Cumple | Administración excluida del helper de mora y de los intereses de préstamo (E4/E6). |
| 19 / 4 | Administración impaga: descontar de intereses y luego ahorro | No cumple | Se permite usar ahorro, pero el cierre informa la deuda sin efectuar ese orden de deducción. La compensación selecciona ahorro/agasajo como fuentes; no intereses de reparto (E7/E8/E11). H4. |
| 20 / 4 | Interés préstamo separado del de actividades; reglas siguientes solo préstamos | Parcial | El fondo anual toma cargos de préstamo y excluye cobros de actividad y multas. Falta el registro completo de ganancias distribuibles de actividades (E6/E9). |
| 21 / 4 | Base = interés total / miembros activos | No cumple | Se reparte por contribuciones históricas; el promedio auxiliar usa todos los participantes, incluidos suspendidos/liquidados, no solo activos (E5/E6). H3. |
| 22 / 4 | Generar ≥65% de la base igual para acceder al reparto completo | No cumple | Se usa ≥65% del interés atribuido según aportes. Puede clasificar distinto al mismo socio (E5). H3. |
| 23 / 4 | No califica: interés propio + 10% de base; sin excedentes | No cumple | Solo se aplica a no calificadores con atribución positiva. El bono toma promedio de todos los miembros. La alternativa proporcional puede omitir esta regla por completo (E5). H3. |
| 24 / 4–5 | Califica: 100% de base y participación en excedentes | No cumple | El punto de partida es la atribución por aportes, no la base igual del reglamento (E5). H3. |
| 25 / 5 | Excedentes exclusivamente a calificadores, proporcionalmente | Parcial | Se distribuyen entre calificadores del umbral vigente, que es diferente. Pueden incluirse estados `settled`. El reparto del excedente es igual por persona; el PDF no define el peso de «proporcional» (E5). H3/H6; aclaración A1. |
| 26 / 5 | Ejemplo base $100, mínimo $65, no calificadores $50/$74 | Requiere aclaración | El ejemplo contiene un error: excedente de A y B es **$76**, no $50. El cálculo actual tampoco reproduce la base del ejemplo sin supuestos sobre aportes (E5 y PDF). A2. |
| 27 / 5 | Revisión general del umbral al cierre con media/moda; sin retroactividad | Parcial | Reglas por grupo y bloqueo después de aprobación. Puede editarse antes del cierre, sin análisis de media/moda ni vigencia futura que separe derechos previos (E2/E10). No se verificó una modificación retroactiva efectivamente realizada. H11. |
| 28 / 6 | Solo ahorro, préstamo y agasajo generan incumplimientos | No cumple | El motor admite atraso y multas de `extra_activity`, con configuración activa; no hay un registro de incumplimientos que delimite esos tres conceptos. No hay actividades reales sancionadas (E4/E11). H5/H7. |
| 29 / 6 | Máximo tres incumplimientos por año | No cumple | No se identificó contador anual de eventos ni control del límite. El número de cuotas pendientes no equivale a ese registro (E2/E4). H5. |
| 30 / 6 | Cuarto incumplimiento: suspensión automática, bloqueo, congelación y 0%/50% según seis meses | No cumple | Suspensión manual; préstamos/actividades sí bloqueados al suspender. El cálculo aplica retención del 50% a todos los suspendidos y no recibe antigüedad. No se impone integralmente congelación del fondo individual (E2/E3/E5/E8/E9). H5. |
| 31 / 6 | Retiro igual a suspensión; sin redistribuciones posteriores | No cumple | No hay un flujo completo de retiro con fecha, antigüedad y derechos congelados. `settled` puede recibir excedentes y no pasa por retención; eliminar membresía elimina su presencia en la consulta del reparto (E2/E5/E6). H6. |
| 32 / 6 | Administración resuelve situaciones no previstas | No verificable | Hay herramientas administrativas, pero no se aportaron resoluciones interpretativas para los vacíos detectados. Una decisión del sistema por defecto no acredita una resolución del fondo. |
| 33 / 6 | Vigencia desde 15/01/2026 | Parcial | El grupo usa el ciclo 2026. No hay versión específica del reglamento con fecha efectiva que permita distinguir situaciones anteriores al 15/01/2026. No se constató aplicación indebida a hechos anteriores. |

## 5. Hallazgos que afectan dinero, derechos o control

### H1. Agasajo con vencimiento tres meses posterior — prioridad alta

**Artículos 4 y 15.** El reglamento fija 15 de febrero; configuración e historial fijan 15 de mayo. Esto desplaza el momento en que se reconoce la mora y la multa. Cambiar la configuración ahora no corrige por sí solo las reglas históricas guardadas en los cargos. Antes de cualquier regularización hay que revisar actas, pagos y multas individualmente; no recalcular o reescribir cobros automáticamente.

### H2. Recargo diario del préstamo a la mitad — prioridad alta

**Artículo 16.** Para un préstamo de $100 al 5%, el interés mensual es $5:

| Día de atraso calendario | Según reglamento | Con configuración real |
| --- | --- | --- |
| Día 16 | $2,50 | $2,50 |
| Día 17 | $2,75 | $2,625 antes de redondeo monetario |
| Día 18 | $3,00 | $2,75 |

La diferencia está en el recargo adicional: **5% de $5 = $0,25 por día**, frente a **2,5% de $5 = $0,125 por día**. No se aplica sobre los $100 de capital. El motor soporta el 5%; la configuración y 118 cargos históricos revisados guardan 2,5%.

Para cargos separados de interés, la base se reduce con pagos parciales; el préstamo combinado con préstamo asociado usa interés teórico mensual. Debe definirse una base uniforme conforme al artículo, sin borrar multas ya devengadas ni cobrar sobre capital.

### H3. Modelo anual distinto del aprobado en el PDF — prioridad crítica

**Artículos 21–25.** Hay cuatro diferencias encadenadas: atribución por aportes en vez de base igual; umbral individual en vez de común; promedio del bono con suspendidos/liquidados; y exclusión de miembros sin atribución, incluso si generaron intereses.

**Ejemplo 1 — todos cumplen el umbral reglamentario:** tres socios activos, $300 de interés total.

| Socio ficticio | Ahorro aportado | Interés generado | Reglamento: base $100, umbral $65 | SOMA |
| --- | --- | --- | --- | --- |
| A | $240 | $100 | $100 | $120 |
| B | $120 | $70 | $100 | $60 |
| C | $240 | $130 | $100 | $120 |
| **Total** | **$600** | **$300** | **$300** | **$300** |

Aunque ambos suman $300, **B recibe $40 menos** que bajo el reglamento. Conciliar centavos no garantiza respetar la regla de derechos.

**Ejemplo 2 — cambia la clasificación:** dos activos, interés total $200. A aporta $80 y genera $55; B aporta $120 y genera $145.

| Socio | Reglamento | SOMA |
| --- | --- | --- |
| A | No alcanza $65: $55 propios + $10 bono = **$65** | Alcanza su umbral individual de $52: **$80** |
| B | Base $100 + excedente $35 = **$135** | Atribución y pago **$120** |

**Ejemplo 3 — sin aportes registrados:** dos activos, fondo $100; A sin aportes genera $100 y B con $100 aportados genera $0. Reglamento: base $50, umbral $32,50; A recibe $95 y B $5. SOMA entrega A $0 y B $100 mediante su alternativa proporcional. Es un caso ficticio que expone una condición no exigida por el PDF, no una acusación sobre un socio actual.

Cuando no hay calificadores o falta excedente, SOMA usa `proportional-fallback`. El PDF no autoriza expresamente sustituir las reglas por esa alternativa: debe resolverse mediante el artículo 32. Tampoco define cómo combinar la base exclusiva de activos con los derechos de suspendidos, por lo que los ejemplos anteriores usan únicamente activos para evitar ese vacío.

### H4. Administración pendiente sin deducción obligatoria — prioridad alta

**Artículo 19.** El cierre incorpora administración a deudas informativas, pero el importe a devolver sigue sumando ahorro e interés sin descontarla en el orden exigido. El mecanismo «pagar con ahorro» no consume primero interés de reparto.

Regla esperada: con interés de $10, ahorro de $100 y administración pendiente de $2, primero se descuentan $2 del interés: interés neto $8 y ahorro intacto $100. Si solo hubiera $1 de interés, se consume ese $1 y luego $1 de ahorro. Se necesita una compensación contable trazable, sin registrar un nuevo ingreso de efectivo al descontar.

### H5. Falta control anual de incumplimientos y antigüedad — prioridad crítica

**Artículos 14, 28–30.** Se dispone de atraso y suspensión manual, pero no de un historial anual de eventos que suspenda automáticamente al cuarto incumplimiento. El helper excluye capital de préstamos y permite actividades. No debe usarse directamente como contador reglamentario.

El cálculo de intereses no recibe fecha de ingreso, suspensión o retiro. Por tanto, aplica el 50% sin poder reconocer el tramo de **menos de seis meses = 0%**. Los 26 registros actuales tienen seis meses o más respecto a la fecha de consulta; esto no acredita la antigüedad a la fecha de cada suspensión. **No se afirma que un pago indebido a alguien con menos de seis meses haya ocurrido.**

La suspensión sí impide nuevos préstamos y asignaciones de actividades. Sin embargo, las herramientas de compensación con ahorro no representan un bloqueo integral del fondo individual hasta cierre. También hay que definir cómo preservar derechos y separar pagos de obligaciones de devolución anticipada de fondos.

### H6. Retiro sin tratamiento financiero equivalente a suspensión — prioridad alta

**Artículo 31.** El estado técnico `settled` no implementa un retiro reglamentario: puede calificar, recibir excedentes y omitir retención. Un caso ficticio con ese estado produce $96,33, de los cuales $23 son excedente posterior. Actualmente no se observaron miembros con ese estado en el grupo.

El método de quitar un miembro borra el vínculo con el grupo, y el reparto consulta miembros vinculados. Esto tampoco conserva por sí solo el expediente de retiro y sus derechos. Hace falta una fecha de retiro y un saldo de derechos separado de la participación futura; no conviene usar la eliminación del vínculo como liquidación financiera.

### H7. Actividades: se registra cobro, no reparto de utilidad — prioridad alta antes de usarlas

**Artículos 10–13, 20 y 28.** Se puede seleccionar participantes, registrar inversión y generar sus cargos. Falta un cierre por actividad que determine utilidad efectivamente realizada, la divida entre participantes y registre el beneficio separado del préstamo.

La interfaz calcula un margen con cantidades asignadas por precio, menos inversión. Una asignación por cobrar no equivale a ingreso recibido: se necesitan ventas/cobros reales, costos y resultado neto. También faltan evidencias de aprobación y participación voluntaria.

La configuración de actividades admite multas de 12,5% y 2,5% diario. No se comprobó una sanción a un no participante y el PDF no define expresamente el tratamiento de una deuda voluntariamente asumida por un participante. Debe excluirse de los incumplimientos que causan suspensión y acordarse cualquier régimen específico sin importarlo automáticamente del ahorro/agasajo. No hay actividades reales en este grupo al corte.

### H8. Disponibilidad de capital validada en interfaz, sin garantía en servidor — prioridad alta

**Artículo 6.** La interfaz consulta caja y restringe montos. El servicio creador valida tasa, máximo y estado del socio, pero no comprueba saldo prestable dentro de la transacción ni reserva capital. Dos solicitudes concurrentes o una llamada directa a la API pueden superar la disponibilidad. No se comprobó que eso haya ocurrido en producción.

### H9. Destino de multas y agasajo sin separación obligatoria — prioridad alta

**Artículo 17.** Excluir las multas de intereses repartibles es correcto. Falta una asignación verificable de multas al capital del agasajo: integrarlas a caja común no demuestra su destino final. El cierre permite decidir devolución de agasajo a todos/algunos/ninguno, pero el PDF no otorga automáticamente esos criterios; requieren decisión documentada y conciliación con multas, gastos y saldo del agasajo.

### H10. Aprobación anticipada y simulaciones dentro del pago — prioridad crítica antes del cierre

**Artículos 1, 21 y derechos del cierre.** La aprobación se habilita desde diciembre, no después del 31 de diciembre. Una vez aprobada, fija importes; cobros posteriores no actualizan ese cierre. Debe acordarse un corte operativo compatible con el período anual y con los cobros de diciembre.

El borrador usa `distribution.current`, que incluye los ajustes de simulación, y la aprobación congela ese borrador como importes pagaderos. Hay ajustes reales de **−$323,64** tanto en cobrado como proyectado. No se aportó su justificación y no se califican como irregularidades por sí solos, pero **un ajuste hipotético puede pasar a dinero aprobado** sin convertirse primero en un ajuste contable sustentado.

Hay controles útiles: el cierre guarda un estado aprobado y las entregas tienen trazabilidad y validación de efectivo. El descuento de caja solo se hace al entregar. Estos controles no validan la fórmula del derecho a recibir ni el origen contable de una simulación.

### H11. Revisión del 65% sin vigencia y análisis exigidos — prioridad media

**Artículo 27.** El porcentaje es editable antes de aprobar el cierre y queda bloqueado después. Falta registrar el análisis de media/moda, la decisión general y desde cuándo afecta nuevos derechos. El bloqueo protege cierres aprobados; no resuelve por sí solo la prohibición de retroactividad durante el año. El PDF debe aclarar qué derechos están consolidados antes del cierre.

### H12. Casos de contabilización que requieren revisión adicional — prioridad media

El rango anual del reporte usa `new Date(year, ...)`, dependiente de la zona horaria del proceso, mientras los vencimientos usan explícitamente Ecuador. Si el contenedor corre en UTC, un cierre del 31 de diciembre puede excluir las últimas cinco horas locales e incluir horas del año anterior. Debe unificarse el corte; no se cuantificó una transacción afectada.

El reporte contempla traspasos internos a `loan_interest`, pero no el interés de un `loan_payment` combinado pagado mediante traspaso de ahorro. El propio código identifica este caso residual. Si existe, puede subestimar el interés generado. Esta revisión no cuantificó operaciones afectadas; se debe cubrir antes de conciliar el cierre definitivo.

La consulta de interés pendiente, líneas 894–954 de E6, no restringe el período o vencimiento al año del ciclo. Si un préstamo tiene cuotas en 2027, estas pueden incorporarse a la proyección presentada para 2026. El cierre pagadero toma la vista actual, no ese pendiente, por lo que este hallazgo afecta directamente la proyección y su clasificación, sin demostrar un pago de interés futuro. Debe separarse el pendiente del ciclo del pendiente total del préstamo.

## 6. Aclaraciones necesarias del propio reglamento

Estas cuestiones deben resolverse documentalmente por la administración/grupo, conforme al artículo 32, antes de convertirlas en reglas automáticas:

| ID | Punto por resolver | Motivo |
| --- | --- | --- |
| A1 | Peso para distribuir excedentes «proporcionalmente» | Art. 25 no dice si el peso es base igual, interés propio u otro. Si se usa base igual, reparto igual puede ser correcto; no se declara incumplimiento solo por ese término. |
| A2 | Corregir el excedente del ejemplo | Art. 26: `(100 − 50) + (100 − 74) = 76`, no 50. Error visible en la página 5 del PDF. |
| A3 | Qué representa «interés generado» | Distinguir devengado, efectivamente cobrado y compensado con ahorro. SOMA usa cobrado/compensado en la vista actual y pendiente en proyección. No se deben pagar intereses pendientes como si fueran efectivo. |
| A4 | Activos y derechos de suspendidos | Art. 21 divide entre activos, pero art. 30 concede a suspendidos un porcentaje del reparto. Definir de qué fondo se cubren esos derechos sin repartir más de lo disponible. |
| A5 | Antigüedad | Definir fecha de ingreso real y si los seis meses se miden a suspensión/retiro o al cierre. `joined_at` informático puede ser una fecha de carga de datos. |
| A6 | Un evento de incumplimiento | Definir si cuenta por mes, por obligación o por préstamo; no contar capital e interés del mismo vencimiento como dos faltas sin decisión expresa. Acordar cómo contar mora prolongada y pagos parciales. |
| A7 | Destino del interés retenido por suspensión/retiro | El PDF no dice expresamente si se redistribuye, reserva o destina al agasajo. SOMA redistribuye retención a activos calificadores. |
| A8 | Ningún calificador o fondo insuficiente | Definir solución cuando no existe receptor de excedente o los bonos exceden el fondo. La alternativa proporcional del código no está expresada en el PDF. |
| A9 | Fecha exacta de cierre y cobros posteriores | Conciliar enero–diciembre con aprobación en diciembre, cuotas del día 15 y cobros posteriores al corte. |
| A10 | Préstamos con vencimiento en 2027 | El ciclo es 2026 y el sistema admite cuotas posteriores. El PDF no define el arrastre ni a qué ciclo pertenecen esos intereses. |
| A11 | Cambio del 65% y derechos consolidados | La revisión al cierre sin retroactividad necesita un período de aplicación y un mecanismo de aprobación. |
| A12 | Agasajo, gastos, multas y saldos no usados | Definir si procede devolver aportes no consumidos y qué pasa con multas afectadas al agasajo; no tratarlos como utilidad de préstamo. |
| A13 | Vigencia desde el 15 de enero | Definir tratamiento de hechos anteriores, primer vencimiento y cuotas de miembros que ingresan después. |
| A14 | Resultados y deudas de actividades | Acordar pérdidas, costos, participantes que aún no pagan y qué hechos constituyen participación. No usar deuda de actividad para el contador de suspensión. |

## 7. Orden propuesto para adaptar SOMA después de esta revisión

1. **Aprobar la interpretación y corregir el ejemplo del PDF.** Resolver especialmente A1, A3–A9 y A11; confirmar si hubo decisiones que sustituyan fecha de agasajo o multa diaria. Dejar una versión aprobada de la metodología.
2. **Revisar divergencias de configuración e historia.** Agasajo de mayo y multas de préstamo al 2,5%. Elaborar diferencias por expediente; cualquier regularización debe conservar comprobantes y movimientos existentes, con ajustes identificables.
3. **Redefinir el reparto y el cierre.** Base de activos, umbral común, bono, excedentes, administración pendiente y tratamiento de simulaciones. Ejecutar ambos modelos en paralelo con datos de prueba y conciliar derechos a centavos antes de sustituir uno.
4. **Implementar incumplimientos, suspensión y retiro.** Eventos anuales, cuarto evento, antigüedad comprobada, fondos congelados y exclusión de redistribuciones posteriores al retiro.
5. **Completar actividades, destino de multas y control de capital.** Contabilidad y reparto por actividad, reserva del agasajo, riesgo preventivo y disponibilidad validada bajo bloqueo al prestar.
6. **Validar comunicación.** El resumen del socio debe mostrar ahorro recuperable, interés bruto, ajuste de suspensión si procede, administración descontada y neto a recibir. Cada importe debe provenir de la metodología aprobada y estar separado de deudas y de dinero aún no entregado.

Este orden es una propuesta para la siguiente fase. **En esta entrega se documentó la auditoría; no se cambió la metodología financiera.**

## 8. Reproducción y criterios de aceptación

Con dependencias de backend instaladas, desde la raíz:

```bash
node docs/auditoria-reglamento-2026.cjs
```

El script solo usa funciones puras del código fuente y datos ficticios; no accede a base de datos, red ni notificaciones. Comprueba los comportamientos auditados y muestra diferencias respecto a los casos inequívocos del reglamento.

Pruebas relacionadas ejecutadas en esta revisión:

```bash
cd backend
npm test -- --runInBand interest-distribution-calculator.spec.ts annual-closeout-interest.spec.ts annual-closeout.service.spec.ts fine-utils.spec.ts group-config.spec.ts loans.service.spec.ts extra-activities.service.spec.ts
```

Para una futura adaptación deberán aprobarse casos de base igual, umbral exacto 65%, bono, cero aportes, suspendidos antes/después de seis meses, retiro sin extras posteriores, cuarto incumplimiento, capital vencido, actividad sin efecto disciplinario, administración interés→ahorro, multas 12,5/2,5 y 50/5, préstamos concurrentes y conciliación de cada centavo. Esta auditoría no sustituye esa validación futura.
