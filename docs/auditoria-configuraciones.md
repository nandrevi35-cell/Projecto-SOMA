# Auditoría de impacto de configuraciones

Fecha: 30 de septiembre de 2026. Alcance: configuración de grupos, generación de cargos, préstamos, multas, automatización de comprobantes, avisos, panel del socio, resumen, reparto y cierre. Revisión de código y pruebas aisladas; no se modificaron configuraciones ni registros monetarios de producción para probar escenarios.

## Matriz de trazabilidad

| Configuración | Efecto lógico | Presentación | Conservación histórica |
| --- | --- | --- | --- |
| Cuotas: activación, monto y día mensual | `configuredGroupCharges` genera nuevos cargos dentro del ciclo; ajusta el día al último del mes | Aportes, matriz del socio, proyección mensual sobre cargos registrados | Generar otra vez no reemplaza cargos; desactivar no elimina pagos ni deudas |
| Agasajo: activación, monto, mes y día | Un cargo anual con período enero y vencimiento configurado | Agasajo, ahorro del socio, aportes históricos usados en reparto | Los importes y vencimientos ya emitidos permanecen |
| Administración: activación, monto y día | Cargos mensuales de administración; no generan multa | Matriz y resumen administrativo | Cargos anteriores permanecen aunque se desactive |
| Préstamos: activación, máximo, tasa y día | API rechaza módulo desactivado, exceso de máximo y tasa distinta; genera capital e interés separados | Solicitud, cuotas, deuda y reportes de intereses | Préstamos anteriores mantienen tasa y reglas; sus nuevas cuotas heredan esa copia |
| Multas: tipo, fijo, porcentaje, diario e inicial | Caja, asignación, avisos y suspensión usan la copia `rules_config` del cargo | Vista previa usa `calculateFineFromDays`; panel del socio usa reglas preservadas y base correcta | Cambiar porcentajes no recalcula dinero cobrado ni reemplaza la copia histórica |
| Actividades extra: activación y multa | Requiere módulo activo, participantes activos y vencimientos del ciclo; multa tomada de la copia del cargo | Actividades y cargos del socio | Archivar conserva cargos/pagos; edición no sustituye importes o asignaciones |
| Comprobantes: activación y máximo diario | Se releen bajo bloqueo antes de aplicar; cupo serializado por grupo | Configuración, cola y diagnóstico de revisión | No reescribe comprobantes aplicados |
| Comprobantes: cuenta receptora | Si está configurada, debe coincidir con el destino completo o un sufijo explícitamente enmascarado de al menos cuatro dígitos | Cuenta editada y diagnóstico de destino no verificado | Un destino desconocido queda para revisión; ningún pago automático se registra |
| Avisos: activación, días, intervalo, multas y vista previa | Cron usa calendario real de Ecuador; vista previa evita encolar mensajes | Configurador y previsualización de mensajes | Logs de entregas se conservan |
| Reparto: cumplimiento, bonificación y retención | Calculador usa política del grupo y reconcilia centavos | Reparto, estimación del socio y detalle de cierre | Editable hasta aprobar cierre; cierre aprobado conserva política e importes |
| Ciclo del grupo | Enero–diciembre de `cycle_year`; cuotas del préstamo pueden vencer posteriormente | Informes usan metadatos del grupo | Cambiar la lógica no modifica cargos históricos |

## Hallazgos corregidos

1. **Cuenta receptora sin control en aplicación automática.** Se guardaba y servía para completar la captura manual, pero no filtraba `AutoApplyService`. Ahora se contrasta antes de registrar el comprobante, bajo bloqueo compartido del grupo. Cuenta ausente, diferente o sufijo numérico sin máscara no se interpreta como coincidencia si existe cuenta configurada. El diagnóstico distingue este caso de un error del importe.
2. **Límite diario vulnerable a concurrencia.** Los bloqueos por socio permitían que dos socios ocuparan el último cupo a la vez. Un bloqueo transaccional por grupo serializa conteo y aplicación. El interruptor y el límite se releen después de esperar. El conteo diario usa el calendario de Ecuador. El guardado de automatización toma primero el grupo para mantener el mismo orden de bloqueo.
3. **Multas mezcladas con ahorro en gráficos del socio.** El abono destinado a multa se resta antes de calcular ahorro, capital cubierto y deuda base. No se modifica el abono guardado.
4. **Base de multa incorrecta en préstamos antiguos combinados.** El panel del socio recibe los préstamos y calcula esa multa sobre interés mensual, conservando la regla del cargo; no aplica el porcentaje al capital.
5. **Fórmula duplicada en simulación de configuración.** La cifra de multa y el total se obtienen del mismo helper financiero usado por los paneles. Los vectores compartidos comprueban paridad frontend/backend para todas las modalidades.
6. **Cero guardado mostrado como campo vacío.** El configurador conserva visualmente valores cero, especialmente tasa y máximo sin límite. Los selectores reconocen días guardados como número o texto. La tasa muestra unidad porcentual y el mes del agasajo unidad singular.

## Interpretación de efectos y límites

- Guardar un monto cambia la siguiente generación; no genera cargos por sí solo ni altera proyecciones basadas en cargos ya emitidos. Así se evita modificar deudas retroactivamente.
- Desactivar un módulo impide nuevas operaciones; sus registros históricos siguen visibles. Ocultar dinero anterior sería una discrepancia, no un efecto correcto del interruptor.
- La cuota anual de agasajo se genera al incluir enero entre los períodos seleccionados. No se vuelve a generar al emitir solo otro mes.
- La validación de cuenta automática se aplica cuando existe una cuenta receptora configurada. Grupos antiguos sin esa configuración conservan su comportamiento; la aprobación manual sigue siendo una decisión administrativa.
- Las copias históricas anteriores a la migración preservan la configuración conocida en su incorporación. No se puede afirmar que reconstruyen una regla antigua que nunca fue almacenada.
- Se verifican fórmulas y cambios de política en bases temporales y mocks. No se ejecutan envíos reales ni cambios experimentales de reglas sobre el grupo operativo. La evidencia no equivale a probar cada combinación de configuración sobre producción.

## Evidencia de validación

Backend: suites de `group-config`, préstamos, asignación, autoaplicación, automatización de avisos, reglas históricas/migraciones, calculador de reparto y cierre. Frontend: paridad de multas con vectores compartidos, `memberFinance`, reparto y reglas del historial. Nuevas regresiones cubren apagado durante espera, reducción del cupo, cuentas completas/enmascaradas, destinos inseguros, ahorro sin multa y multa de préstamo sobre interés.

Resultado: 504 pruebas backend y 119 frontend aprobadas (623); ambas compilaciones aprobadas. Tras el ajuste del calendario diario se repitieron las tres suites afectadas (55 pruebas). ESLint sigue sin pasar en archivos con deuda previa de formato y tipado; esta auditoría no incluye reformatear o migrar todo el repositorio. No se requiere migración de base de datos.
