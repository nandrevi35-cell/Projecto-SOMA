// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { formatReceiptReceivedAt } from './page';

describe('formatReceiptReceivedAt', () => {
    it('interpreta los timestamps históricos sin offset como UTC y los muestra en Ecuador', () => {
        expect(formatReceiptReceivedAt('2026-09-15 18:21:08.744304')).toContain('13:21');
    });
});
