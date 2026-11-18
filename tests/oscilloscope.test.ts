import { describe, expect, it } from 'vitest';
import { Circuit } from '../src/moteur/circuit';
import { GenerateurAlternatif, Led, Oscilloscope, Pile, Resistance } from '../src/moteur/composants';

const DT = 1 / 60;

/** Générateur sur une résistance, oscilloscope branché aux bornes de la résistance. */
function montage(tension: number, frequence: number) {
  const c = new Circuit();
  const g = c.ajouter(new GenerateurAlternatif(tension, frequence, 0));
  const r = c.ajouter(new Resistance(1000, 5));
  const o = c.ajouter(new Oscilloscope());
  c.relier(g, 0, r, 0);
  c.relier(r, 1, g, 1);
  c.relier(o, 'CH1', r, 0);
  c.relier(o, 'Masse', r, 1);
  return { c, g, r, o };
}

describe('Oscilloscope', () => {
  it('mesure la période et la fréquence d’une sinusoïde 50 Hz', () => {
    const { c, o } = montage(6, 50);
    c.pas(DT);
    const m = o.mesures!;
    expect(m.periode).toBeCloseTo(0.02, 4); // T = 20 ms
    expect(m.frequence).toBeCloseTo(50, 1);
    expect(m.max).toBeCloseTo(6 * Math.SQRT2, 2); // Umax = U·√2
    expect(m.crete).toBeCloseTo(12 * Math.SQRT2, 1);
    expect(m.efficace).toBeCloseTo(6, 1);
    expect(Math.abs(m.moyenne)).toBeLessThan(0.05);
  });

  it('affiche une trace stable, déclenchée sur le front montant', () => {
    const { c, o } = montage(6, 50);
    c.pas(DT);
    const debut1 = o.trace[0];
    const pente1 = o.trace[1] - o.trace[0];
    for (let k = 0; k < 7; k++) c.pas(DT); // plusieurs rafraîchissements
    // Pré-déclenchement : le passage par zéro montant est au 2e échantillon
    expect(o.trace[0]).toBeLessThan(0);
    expect(Math.abs(o.trace[1])).toBeLessThan(1e-6);
    expect(o.trace[2]).toBeGreaterThan(0);
    expect(o.trace[0]).toBeCloseTo(debut1, 6);
    expect(o.trace[1] - o.trace[0]).toBeCloseTo(pente1, 6);
  });

  it('suit la base de temps : 1 kHz sur 0,2 ms/div', () => {
    const { c, o } = montage(3, 1000);
    o.ecrire('tempsDiv', 2e-4); // écran = 2 ms = 2 périodes
    c.pas(DT);
    expect(o.mesures!.periode).toBeCloseTo(1e-3, 6);
    expect(o.mesures!.frequence).toBeCloseTo(1000, 0);
  });

  it('ne donne pas de période quand moins de deux périodes sont à l’écran', () => {
    const { c, o } = montage(6, 50);
    o.ecrire('tempsDiv', 1e-3); // écran = 10 ms < 2 périodes
    c.pas(DT);
    expect(o.mesures!.periode).toBeNaN();
  });

  it('calcule l’écart entre les curseurs T1 et T2', () => {
    const o = new Oscilloscope();
    o.ecrire('tempsDiv', 0.005);
    o.ecrire('t1', 1);
    o.ecrire('t2', 5);
    expect(o.ecartCurseurs()).toBeCloseTo(0.02, 9); // 4 div × 5 ms = 20 ms → 50 Hz
  });

  it('tourne les boutons de calibre cran par cran, sans sortir de la plage', () => {
    const o = new Oscilloscope();
    o.cran('voltsDiv', +1);
    expect(o.num('voltsDiv')).toBe(5);
    o.cran('tempsDiv', -1);
    expect(o.num('tempsDiv')).toBe(0.002);
    for (let k = 0; k < 20; k++) o.cran('voltsDiv', +1);
    expect(o.num('voltsDiv')).toBe(20);
  });

  it('montre une tension continue comme une droite (pas de période)', () => {
    const c = new Circuit();
    const p = c.ajouter(new Pile(9, 0));
    const o = c.ajouter(new Oscilloscope());
    const r = c.ajouter(new Resistance(1000));
    c.relier(p, '+', r, 0);
    c.relier(r, 1, p, '−');
    c.relier(o, 'CH1', p, '+');
    c.relier(o, 'Masse', p, '−');
    c.pas(DT);
    expect(o.mesures!.max).toBeCloseTo(9, 6);
    expect(o.mesures!.min).toBeCloseTo(9, 6);
    expect(o.mesures!.periode).toBeNaN();
  });

  it('montre le redressement simple alternance aux bornes d’une résistance en série avec une LED', () => {
    const c = new Circuit();
    const g = c.ajouter(new GenerateurAlternatif(6, 50, 0));
    const l = c.ajouter(new Led('rouge'));
    const r = c.ajouter(new Resistance(330));
    const o = c.ajouter(new Oscilloscope());
    c.relier(g, 0, l, 0);
    c.relier(l, 1, r, 0);
    c.relier(r, 1, g, 1);
    c.relier(o, 'CH1', r, 0);
    c.relier(o, 'Masse', r, 1);
    c.pas(DT);
    const m = o.mesures!;
    expect(m.min).toBeGreaterThan(-0.01); // alternances négatives supprimées
    expect(m.max).toBeGreaterThan(5.5); // Û − V_F ≈ 6,5 V
    expect(m.periode).toBeCloseTo(0.02, 3);
  });

  it('reste rapide : une acquisition de 301 points avec LED en moins de 30 ms', () => {
    const c = new Circuit();
    const g = c.ajouter(new GenerateurAlternatif(6, 50, 1));
    const l = c.ajouter(new Led('rouge'));
    const r = c.ajouter(new Resistance(330));
    const o = c.ajouter(new Oscilloscope());
    c.relier(g, 0, l, 0);
    c.relier(l, 1, r, 0);
    c.relier(r, 1, g, 1);
    c.relier(o, 'CH1', r, 0);
    c.relier(o, 'Masse', r, 1);
    c.pas(DT); // échauffement du JIT
    const t0 = performance.now();
    for (let k = 0; k < 6; k++) c.pas(0.1); // 6 acquisitions
    expect((performance.now() - t0) / 6).toBeLessThan(30);
  });
});
