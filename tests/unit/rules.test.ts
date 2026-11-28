import { describe, expect, it } from 'vitest';
import { rules, validateRules, type Rules } from '../../src/rules';

const clone = (): Rules => JSON.parse(JSON.stringify(rules));

describe('rules.json', () => {
  it('konsisten', () => {
    expect(validateRules(rules)).toEqual([]);
  });
  it('punya versi dan sumber', () => {
    expect(rules.version).toMatch(/\S/);
    expect(rules.sources.length).toBeGreaterThan(0);
  });
  it('nilai panduan verifikator untuk foto', () => {
    expect(rules.photo.maxBytes).toBe(2 * 1024 * 1024);
    expect(rules.photo.aspect).toEqual({ w: 3, h: 4 });
    expect(rules.photo.background.hex).toBe('#FFFFFF');
    expect(rules.photo.face.min).toBe(0.25);
    expect(rules.photo.face.max).toBe(0.3);
    expect(rules.photo.format).toBe('image/jpeg');
  });
  it('hal yang belum pasti ditandai TODO_CONFIRM', () => {
    expect(rules.photo.face.status).toBe('TODO_CONFIRM');
    expect(rules.documents.status).toBe('TODO_CONFIRM');
    expect(rules.dateFormats.status).toBe('TODO_CONFIRM');
    expect(rules.todoConfirm.length).toBeGreaterThanOrEqual(4);
  });
  it('mendeteksi salah ketik admin', () => {
    const r = clone();
    r.photo.face.min = 0.35;
    r.photo.output.h = 1500;
    r.photo.background.hex = 'putih';
    r.photo.face.source = 'tidak-ada';
    const e = validateRules(r);
    expect(e.some((x) => x.includes('min < target < max'))).toBe(true);
    expect(e.some((x) => x.includes('aspect'))).toBe(true);
    expect(e.some((x) => x.includes('hex'))).toBe(true);
    expect(e.some((x) => x.includes('tidak-ada'))).toBe(true);
  });
});
