import { getMessageCatalogPreviews } from './message-previews';

describe('galería de mensajes', () => {
  it('expone todos los estados principales sin marcadores pendientes', () => {
    const previews = getMessageCatalogPreviews();
    expect(previews.length).toBeGreaterThanOrEqual(14);
    expect(new Set(previews.map((item) => item.id)).size).toBe(previews.length);
    for (const item of previews) {
      expect(item.message).toContain('SOMA');
      expect(item.message).not.toMatch(/\{[a-zA-Z]+\}/);
    }
  });
});
