import { describe, expect, it } from 'vitest';
import { formatMemberName } from './memberName';

describe('formatMemberName', () => {
  it('shows both surnames before both names', () => {
    expect(formatMemberName({ first_name: 'Nixon', middle_name: 'Josue', last_name: 'Andrade', second_last_name: 'Velez' }))
      .toBe('Andrade Velez - Nixon Josue');
  });

  it('handles missing optional parts without stray separators', () => {
    expect(formatMemberName({ first_name: 'Ana', last_name: 'Ponce' })).toBe('Ponce - Ana');
    expect(formatMemberName({ first_name: 'Ana' })).toBe('Ana');
  });
});
