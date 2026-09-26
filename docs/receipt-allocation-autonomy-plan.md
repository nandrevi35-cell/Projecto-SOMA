# Autonomía de comprobantes y asignación de pagos

## Objetivo y límite

El objetivo es resolver sin intervención administrativa todos los pagos cuya autenticidad, titular, importe e intención puedan verificarse. «Autonomía total» no debe significar aprobar imágenes por coincidencia numérica: cuando falte una prueba, SOMA debe pedir aclaración al socio o conciliar con el banco y mantener el dinero sin asignar hasta resolverlo. Nunca se inventa un cargo pagado.

## Línea de base (julio–septiembre de 2026)

De 78 imágenes recibidas, 49 se autoaplicaron, 7 se vincularon manualmente, 15 se descartaron y 7 seguían abiertas al auditar. Cuatro de las siete vinculaciones manuales carecían de un número de transacción extraído; tres tenían propuesta `sequential_fill`. En tres de los cuatro casos sin número, la propuesta de cargos coincidió con el registro final. En los secuenciales hubo diferencias reales entre propuesta y decisión humana. Las capturas que no eran comprobantes y los desembolsos reenviados también originaron alertas equivocadas.

## Flujo objetivo

1. **Identificar el hecho bancario.** OCR solo propone campos. Conciliar número, importe, fecha, cuenta destino y estado con movimientos bancarios o un archivo bancario firmado/importado. Sin conciliación externa, mantener una clase explícita «comprobante plausible, dinero no confirmado».
2. **Identificar al pagador y su intención.** Resolver teléfono y titular, pero permitir que un familiar indique a quién paga. Ofrecer por WhatsApp una confirmación estructurada cuando varias interpretaciones son posibles: socio(s), período, cuota/préstamo/agasajo y desglose de importes. La respuesta se vincula al `intake_id`, no a un texto suelto.
3. **Asignar con reglas versionadas.** Calcular en centavos. Distinguir pago exacto único, varias combinaciones exactas, parcial, anticipo y excedente. Para parciales, usar una política de grupo publicada (por ejemplo, deuda vencida más antigua y luego período corriente) solo si el socio la aceptó y no existe una instrucción contradictoria. Multas y capital/interés requieren desglose propio; no convertir una multa condonada en cobrada.
4. **Registrar o preguntar.** Si existe una única asignación respaldada por evidencia y reglas, aplicar en transacción con bloqueo, idempotencia por movimiento bancario y relectura de saldos. Si hay empate o información insuficiente, enviar una pregunta concreta al socio y pausar. Al expirar la aclaración, enviar a una cola administrativa con motivo verificable y propuesta, no una alerta genérica.
5. **Cerrar el ciclo.** Acusar recibo, confirmar solo tras registrar, y guardar decisión, versión de reglas, evidencia, aclaraciones, asignaciones, reversos y notificaciones. Un anticipo o sobrante requiere saldo a favor explícito en un libro auxiliar; no se pierde ni se fuerza sobre cargos futuros.

## Entregas y puertas de seguridad

- **Primer incremento implementado localmente:** el motor señala cuando varias combinaciones exactas explican el mismo importe; ya no se autoriza automáticamente una elección basada solo en prioridad. Una aclaración de concepto del propio socio (por ejemplo, «mi cuota de $20») puede acotar la búsqueda a un único resultado, y el mismo filtro se revalida bajo lock. Si los cargos elegidos cambian entre propuesta y confirmación, se detiene el registro. Esto afecta únicamente decisiones futuras; no reprocesa ni modifica pagos existentes.
- **Segundo incremento implementado localmente:** para un remitente con dependientes formales, se cubren primero sus cargos vencidos y actuales y se busca el remanente en cargos actuales de la familia. Por ejemplo, de $200 se proponen $130 al líder y $70 a familiares si esa distribución es única; no se anticipan meses futuros del líder. Compartir teléfono, por sí solo, no autoriza la inferencia. La relación familiar y los cargos se revalidan antes de autoaplicar; si hay varias distribuciones posibles, el remanente queda sin asignar y se explica en el panel administrativo. No altera comprobantes ni registros económicos anteriores.
- **A. Observabilidad y datos:** etiquetar retrospectivamente casos manuales, duplicados y falsos comprobantes; medir precisión por banco/formato y motivo de intervención. Crear simulador que reproduzca el estado de cargos en la fecha del recibo, no el saldo actual.
- **B. Conciliación e intención:** integrar extracto bancario, referencia única de pago y diálogo de aclaración por WhatsApp. Vincular cada respuesta a un caso abierto con expiración y autenticación del número.
- **C. Motor de asignación:** devolver alternativas y evidencia, detectar empates, implementar política de parciales/anticipos y libro de saldos a favor. Reproducir casos históricos como pruebas de regresión.
- **D. Despliegue gradual:** modo sombra, piloto por grupo y límites configurables por importe/riesgo. Exigir cero asignaciones incorrectas en el conjunto de regresión, conciliación de centavos y mecanismo probado de reverso antes de ampliar autonomía.

Medir por separado: porcentaje de pagos reales resueltos sin administrador, asignaciones corregidas/revertidas, tiempo de resolución y falsos avisos. La meta operativa es cero trabajo administrativo en casos verificables, no cero excepciones a costa de registrar dinero incorrectamente.
