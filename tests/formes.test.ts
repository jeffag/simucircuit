import { describe, expect, it } from 'vitest';
import { Circuit } from '../src/moteur/circuit';
import { FormeOnde, GenerateurAlternatif, Multimetre, Oscilloscope, Resistance, onde } from '../src/moteur/composants';

const DT = 1 / 60;

function montage(forme: FormeOnde, tension: number, frequence: number) {
  const c = new Circuit();
  const g = c.ajouter(new GenerateurAlternatif(tension, frequence, 0, forme));
  const r = c.ajouter(new Resistance(1000, 5));
  const o = c.ajouter(new Oscilloscope());
  const v = c.ajouter(new Multimetre('numerique', 'Vac'));
  c.relier(g, 0, r, 0);
  c.relier(r, 1, g, 1);
  for (const m of [o, v] as const) {
    c.relier(m, 0, r, 1); // masse / COM
    c.relier(m, 1, r, 0); // CH1 / VΩA
  }
  return { c, g, o, v };
}

describe('Formes d’onde du générateur', () => {
  it('normalise les trois formes (crête = 1, départ montant)', () => {
    for (const forme of ['sinus', 'carre', 'triangle'] as FormeOnde[]) {
      expect(onde(forme, Math.PI / 2)).toBeCloseTo(1, 9);
      expect(onde(forme, (3 * Math.PI) / 2)).toBeCloseTo(-1, 9);
    }
    expect(onde('triangle', 0)).toBe(0);
    expect(onde('triangle', Math.PI / 4)).toBeCloseTo(0.5, 9); // rampe linéaire
    expect(onde('carre', 0.01)).toBe(1);
    expect(onde('carre', Math.PI + 0.01)).toBe(-1);
  });

  it('adapte la valeur crête à la forme pour une même valeur efficace', () => {
    expect(new GenerateurAlternatif(6, 50, 0, 'sinus').crete()).toBeCloseTo(6 * Math.SQRT2, 9);
    expect(new GenerateurAlternatif(6, 50, 0, 'carre').crete()).toBe(6);
    expect(new GenerateurAlternatif(6, 50, 0, 'triangle').crete()).toBeCloseTo(6 * Math.sqrt(3), 9);
  });

  it.each([
    ['carre', 1],
    ['triangle', Math.sqrt(3)],
  ] as const)('signal %s : U eff au voltmètre, Umax et T à l’oscilloscope', (forme, facteur) => {
    const { c, o, v } = montage(forme, 5, 50);
    for (let k = 0; k < 180; k++) c.pas(DT);
    expect(v.lecture).toBeCloseTo(5, 1);
    expect(o.mesures!.max).toBeCloseTo(5 * facteur, 1);
    expect(o.mesures!.periode).toBeCloseTo(0.02, 4);
    expect(o.mesures!.efficace).toBeCloseTo(5, 1);
  });

  it.each(['sinus', 'carre', 'triangle'] as const)('mesure 1 kHz en signal %s (0,5 ms/div)', (forme) => {
    const { c, o } = montage(forme, 3, 1000);
    o.ecrire('tempsDiv', 5e-4);
    c.pas(DT);
    expect(o.mesures!.periode).toBeCloseTo(1e-3, 6);
    expect(o.mesures!.frequence).toBeCloseTo(1000, 0);
  });

  it('plafonne la fréquence à 1 kHz', () => {
    const g = new GenerateurAlternatif();
    g.ecrire('frequence', 5000);
    expect(g.num('frequence')).toBe(1000);
  });

  it('conserve la forme à l’enregistrement', () => {
    const c = new Circuit();
    c.ajouter(new GenerateurAlternatif(4, 200, 1, 'triangle'));
    const g = Circuit.charger(JSON.parse(JSON.stringify(c.serialiser()))).composants[0] as GenerateurAlternatif;
    expect(g.forme).toBe('triangle');
    expect(g.num('frequence')).toBe(200);
  });
});
