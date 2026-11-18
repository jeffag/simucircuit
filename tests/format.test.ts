import { describe, expect, it } from 'vitest';
import { formaterValeur, lireValeur } from '../src/moteur/format';

describe('Mise en forme des grandeurs', () => {
  it('utilise la virgule et les préfixes SI', () => {
    expect(formaterValeur(4700, 'Ω')).toBe('4,70 kΩ');
    expect(formaterValeur(4700, 'Ω', 3, true)).toBe('4,7 kΩ');
    expect(formaterValeur(0.0213, 'A')).toBe('21,3 mA');
    expect(formaterValeur(9, 'V', 4)).toBe('9,000 V');
    expect(formaterValeur(0.9999, 'A')).toBe('1,00 A');
    expect(formaterValeur(0, 'W')).toBe('0 W');
    expect(formaterValeur(-1.5, 'V')).toBe('-1,50 V');
  });
});

describe('Lecture des saisies', () => {
  it('comprend les notations usuelles', () => {
    expect(lireValeur('330')).toBe(330);
    expect(lireValeur('4,7k')).toBeCloseTo(4700);
    expect(lireValeur('4k7')).toBeCloseTo(4700);
    expect(lireValeur('2.2 kΩ')).toBeCloseTo(2200);
    expect(lireValeur('20m')).toBeCloseTo(0.02);
    expect(lireValeur('1M')).toBe(1e6);
    expect(lireValeur('9 V')).toBe(9);
    expect(lireValeur('abc')).toBeNaN();
  });
});
