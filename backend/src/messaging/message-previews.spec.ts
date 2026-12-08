import { getMessageCatalogPreviews } from './message-previews';

describe('galería de mensajes', () => {
  it('expone todos los estados principales sin marcadores pendientes', () => {
    const previews = getMessageCatalogPreviews();
    expect(previews.length).toBeGreaterThanOrEqual(14);
    // Cada mensaje que el sistema envía a un socio tiene su ejemplo aquí. Antes la
    // confirmación de pago real se armaba aparte y la galería mostraba otra distinta.
    const ids = previews.map((item) => item.id);
    for (const required of [
      'verification', 'not_found', 'approval', 'recovery', 'activation', 'phone_mismatch',
      'receipt_full', 'receipt_done', 'receipt_partial', 'receipt_family', 'receipt_suspended_partial', 'receipt_suspended_full', 'receipt_group_question', 'receipt_review', 'receipt_dismissed',
      'receipt_unreadable', 'receipt_escalated', 'receipt_technical', 'voucher_reversed',
      'debt', 'debt_family', 'suspended', 'loan', 'loan_request_rejected', 'loan_request_adjusted',
      'receipt_extra_savings', 'extra_savings_deposit', 'extra_savings_withdrawal_approved', 'extra_savings_withdrawal_rejected', 'extra_savings_delivery', 'closure', 'annual_closeout', 'annual_closeout_2027', 'annual_correction',
      'failed_month', 'failed_month_last', 'failed_month_limit', 'group_welcome', 'group_welcome_family', 'group_welcome_household', 'group_welcome_document', 'failed_month_family', 'loan_head', 'guarantor_assigned', 'guarantor_charged', 'birthday', 'birthday_relay',
      'admin_fee_cover', 'admin_fee_cover_family', 'admin_fee_payout',
      'loan_offer', 'loan_offer_head', 'loan_offer_accepted', 'loan_offer_declined', 'loan_offer_which', 'loan_offer_failed', 'loan_offer_test', 'loan_offer_test_answer',
      'group_chat_cycle_start', 'group_chat_month_start', 'group_chat_summary', 'group_chat_summary_all_paid', 'group_chat_loan', 'group_chat_activity',
    ]) expect(ids).toContain(required);
    expect(new Set(previews.map((item) => item.id)).size).toBe(previews.length);
    for (const item of previews) {
      expect(item.message).toContain('SOMA');
      expect(item.message).not.toMatch(/\{[a-zA-Z]+\}/);
    }
  });
});
