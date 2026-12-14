import type { AllocationResult } from '../charges/allocation.service';
import type { ParsedReceipt } from '../charges/receipt-parser';
import type { NotAReceiptVerdict } from './not-a-receipt';

export type ReceiptIssueCategory =
  | 'none'
  | 'not_a_receipt'
  | 'duplicate'
  | 'not_incoming'
  | 'identity'
  | 'extraction'
  | 'allocation'
  | 'document_review'
  | 'operational'
  | 'system';

export interface ReceiptDiagnosis {
  category: ReceiptIssueCategory;
  code: string;
  summary: string;
  action: string;
  // Facts only. A missing OCR field is not proof that the original image lacks it.
  evidence: Record<string, boolean | number | string | null>;
}

export interface ReceiptDiagnosisInput {
  parsed: ParsedReceipt;
  ocrText: string;
  phoneMatchCount: number;
  reversedDirection: boolean;
  allocation?: AllocationResult | null;
  duplicateOfIntakeId?: string | null;
  autoApply?: { applied: boolean; reason?: string } | null;
  /** Monto de la segunda lectura independiente (OcrService.extractReceipt); se guarda como evidencia. */
  amountCheck?: number | null;
  /** La imagen es, con certeza, otra cosa (pantalla de SOMA): se descarta sola. */
  notAReceipt?: NotAReceiptVerdict | null;
}

const diagnosis = (
  category: ReceiptIssueCategory,
  code: string,
  summary: string,
  action: string,
  evidence: ReceiptDiagnosis['evidence'],
): ReceiptDiagnosis => ({ category, code, summary, action, evidence });

/** Describe what the pipeline knows, not a speculative fault in the member's receipt. */
export function diagnoseReceipt(
  input: ReceiptDiagnosisInput,
): ReceiptDiagnosis {
  const {
    parsed,
    ocrText,
    phoneMatchCount,
    reversedDirection,
    allocation,
    autoApply,
  } = input;
  const evidence = {
    ocrCharacters: ocrText.trim().length,
    amountDetected: parsed.amount !== undefined,
    dateDetected: !!parsed.date,
    transactionDetected: !!parsed.transactionId,
    bankDetected: !!parsed.bankName,
    phoneMatchCount,
    allocationStrategy: allocation?.strategy || null,
    alternativeExactMatches: allocation?.ambiguousExactMatch || false,
    allocationCount: allocation?.allocations.length || 0,
    leftoverAmount: allocation?.leftoverAmount ?? null,
    // Revisar Pagos no precarga un monto en el que las dos lecturas no coinciden.
    ...(input.amountCheck !== undefined ? { amountSecondReading: input.amountCheck } : {}),
  };

  if (input.notAReceipt) {
    return diagnosis(
      'not_a_receipt',
      input.notAReceipt.code,
      'No es un comprobante: captura de una pantalla de SOMA',
      'Nada que registrar; se descartó automáticamente y no se avisó a nadie.',
      evidence,
    );
  }

  if (autoApply?.reason === 'destination_account_unverified') {
    return diagnosis(
      'document_review',
      'destination_account_unverified',
      'Cuenta o titular receptor pendientes de verificación',
      'Contrastar el sufijo y el titular impresos con la configuración del grupo.',
      evidence,
    );
  }

  if (input.duplicateOfIntakeId || autoApply?.reason === 'duplicate_receipt') {
    return diagnosis(
      'duplicate',
      'duplicate_receipt',
      'Comprobante ya recibido o registrado',
      'Verificar el registro original; no volver a aplicar el pago.',
      evidence,
    );
  }
  if (reversedDirection) {
    return diagnosis(
      'not_incoming',
      'reversed_direction',
      'Dirección de transferencia pendiente de verificar',
      'Contrastar la cuenta receptora del grupo y verificar si es un desembolso u otra operación antes de registrarlo como ingreso.',
      evidence,
    );
  }
  if (autoApply?.reason === 'identity_changed') {
    return diagnosis(
      'identity',
      'identity_changed',
      'La identidad ya no coincide con el registro original',
      'Confirmar número, socio y grupo antes de reintentar.',
      evidence,
    );
  }
  if (phoneMatchCount === 0) {
    return diagnosis(
      'identity',
      'phone_not_matched',
      'Número sin socio identificado',
      'Relacionar el número con un socio antes de revisar importes.',
      evidence,
    );
  }
  if (phoneMatchCount > 1) {
    return diagnosis(
      'identity',
      'phone_ambiguous',
      'Número asociado a más de un grupo',
      'Seleccionar el grupo y socio correctos; no asignar automáticamente.',
      evidence,
    );
  }
  if (autoApply?.reason === 'document_unverified') {
    return diagnosis(
      'document_review',
      'document_unverified',
      'La imagen no tiene señales bancarias suficientes para tratarla como pago',
      'Comprobar visualmente si es un comprobante; no registrar importes extraídos de capturas ajenas.',
      evidence,
    );
  }
  if (parsed.amount === undefined) {
    return diagnosis(
      'extraction',
      'amount_not_detected',
      'SOMA no pudo extraer el monto',
      'Comparar imagen y texto OCR; corregir el extractor si el monto es visible.',
      evidence,
    );
  }
  if (!parsed.transactionId) {
    return diagnosis(
      'extraction',
      'transaction_not_detected',
      'SOMA no identificó el número de transacción',
      'Comprobar si está impreso; ajustar el parser o revisar manualmente.',
      evidence,
    );
  }
  if (!parsed.date) {
    return diagnosis(
      'extraction',
      'date_not_detected',
      'SOMA no identificó una fecha válida',
      'Comparar la fecha visible con el OCR; no sustituirla por la fecha actual.',
      evidence,
    );
  }
  if (autoApply?.reason === 'internal_error') {
    return diagnosis(
      'system',
      'internal_error',
      'Falló el procesamiento interno',
      'Revisar logs técnicos y reintentar; no pedir otro comprobante por este motivo.',
      evidence,
    );
  }
  if (
    autoApply?.reason === 'daily_cap_reached' ||
    autoApply?.reason === 'auto_apply_disabled'
  ) {
    return diagnosis(
      'operational',
      autoApply.reason,
      'Automatización pausada por configuración o límite',
      'Revisar la configuración; el comprobante puede ser válido.',
      evidence,
    );
  }
  if (autoApply?.reason === 'amount_unconfirmed') {
    return diagnosis(
      'extraction',
      'amount_unconfirmed',
      'Dos lecturas del monto no coinciden',
      'Mirar el monto en la imagen y registrar el pago a mano si es correcto.',
      evidence,
    );
  }
  if (autoApply?.reason === 'possible_duplicate') {
    return diagnosis(
      'duplicate',
      'possible_duplicate',
      'Parecido a un pago ya registrado del mismo socio',
      'Comparar con el pago del mismo monto y fecha: si es el mismo comprobante reenviado, descartarlo.',
      evidence,
    );
  }
  if (autoApply?.reason === 'amount_above_auto_cap') {
    return diagnosis(
      'document_review',
      'amount_above_auto_cap',
      'Monto mayor al tope del registro automático',
      'Confirmar en el estado de cuenta del banco que la transferencia llegó antes de registrarla.',
      evidence,
    );
  }
  if (autoApply?.reason === 'date_out_of_range') {
    return diagnosis(
      'document_review',
      'date_out_of_range',
      'Fecha fuera de la ventana automática',
      'Verificar la fecha del comprobante y decidir manualmente.',
      evidence,
    );
  }
  if (autoApply?.reason === 'strategy_changed_on_recheck') {
    return diagnosis(
      'allocation',
      'allocation_changed',
      'Los cargos cambiaron antes de confirmar',
      'Recalcular contra los saldos actuales; no usar la propuesta anterior.',
      evidence,
    );
  }
  if (autoApply?.reason === 'ambiguous_exact_match' || allocation?.ambiguousExactMatch) {
    return diagnosis(
      'allocation',
      'ambiguous_exact_match',
      'El importe coincide exactamente con más de una distribución de cargos',
      'Preguntar al socio qué concepto y período quiso pagar antes de registrar.',
      evidence,
    );
  }
  if (
    allocation &&
    (allocation.strategy === 'none' ||
      allocation.leftoverAmount > 0.005 ||
      allocation.partiallyCoveredChargeId)
  ) {
    return diagnosis(
      'allocation',
      'allocation_requires_review',
      'El importe no tiene una asignación inequívoca',
      'Revisar cargos, periodos, multas y posibles pagos adelantados.',
      evidence,
    );
  }
  if (autoApply?.reason === 'strategy_not_exact_match') {
    return diagnosis(
      'allocation',
      'allocation_requires_review',
      'La asignación requiere criterio humano',
      'Revisar cargos y posibles pagos parciales.',
      evidence,
    );
  }
  if (autoApply?.applied) {
    return diagnosis(
      'none',
      'auto_applied',
      'Pago autoaplicado',
      'Consultar el voucher y las asignaciones registradas.',
      evidence,
    );
  }
  return diagnosis(
    'none',
    'ready_or_pending',
    'No se detectó una anomalía en la propuesta',
    'Confirmar el estado final del voucher.',
    evidence,
  );
}
