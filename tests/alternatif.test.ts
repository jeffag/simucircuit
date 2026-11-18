import { describe, expect, it } from 'vitest';
import { Circuit } from '../src/moteur/circuit';
import { GenerateurAlternatif, Led, Multimetre, Resistance, Wattmetre } from '../src/moteur/composants';

const DT = 1 / 60;
/** Simule `duree` secondes à 60 images par seconde. */
function simuler(c: Circuit, duree: number) {
  for (let k = 0; k < Math.round(duree * 60); k++) c.pas(DT);
}

describe('Générateur alternatif', () => {
  it('produit e(t) = U·√2·sin(2πft)', () => {
    const g = new GenerateurAlternatif(10, 50, 0);
    g.fixerTemps(0.005); // quart de période : crête
    expect(g.fem()).toBeCloseTo(10 * Math.SQRT2, 9);
    g.fixerTemps(0.015); // trois quarts : crête négative
    expect(g.fem()).toBeCloseTo(-10 * Math.SQRT2, 9);
  });

  it('découpe chaque image en sous-pas (au moins 24 points par période)', () => {
    const c = new Circuit();
    const g = c.ajouter(new GenerateurAlternatif(6, 50, 1));
    const r = c.ajouter(new Resistance(100));
    c.relier(g, 0, r, 0);
    c.relier(r, 1, g, 1);
    c.pas(DT);
    expect(c.regimeVariable).toBe(true);
    expect(c.sousPas).toBe(20); // 50 Hz × 1/60 s × 24
  });

  it('donne I eff = U / R et des appareils cohérents (V∿, V⎓, A∿, wattmètre)', () => {
    const c = new Circuit();
    const g = c.ajouter(new GenerateurAlternatif(10, 50, 0));
    const r = c.ajouter(new Resistance(100, 5));
    const vac = c.ajouter(new Multimetre('numerique', 'Vac'));
    const vdc = c.ajouter(new Multimetre('numerique', 'V'));
    const aac = c.ajouter(new Multimetre('numerique', 'Aac'));
    const w = c.ajouter(new Wattmetre());
    c.relier(g, 0, aac, 'VΩA');
    c.relier(aac, 'COM', w, 'I entrée');
    c.relier(w, 'I sortie', r, 0);
    c.relier(r, 1, g, 1);
    for (const m of [vac, vdc]) {
      c.relier(m, 'VΩA', r, 0);
      c.relier(m, 'COM', r, 1);
    }
    c.relier(w, 'U +', r, 0);
    c.relier(w, 'U −', r, 1);
    simuler(c, 3);
    expect(vac.lecture).toBeCloseTo(10, 1); // valeur efficace
    expect(Math.abs(vdc.lecture)).toBeLessThan(0.2); // valeur moyenne ≈ 0
    expect(aac.lecture).toBeCloseTo(0.1, 2);
    expect(r.courantEff).toBeCloseTo(0.1, 2);
    expect(w.pAffichee).toBeCloseTo(1, 1); // P = U eff × I eff = 1 W
    expect(w.uAffichee).toBeCloseTo(10, 1);
    expect(vac.affichage()).toMatch(/V~$/);
  });

  it('allume une LED une alternance sur deux (redressement simple alternance)', () => {
    const c = new Circuit();
    const g = c.ajouter(new GenerateurAlternatif(6, 50, 1));
    const r = c.ajouter(new Resistance(330));
    const l = c.ajouter(new Led('rouge'));
    c.relier(g, 0, r, 0);
    c.relier(r, 1, l, 0);
    c.relier(l, 1, g, 1);
    simuler(c, 2);
    expect(l.detruit).toBe(false);
    // Luminosité moyenne : allumée environ 40 % du temps, pic ≈ 19 mA
    expect(l.luminosite).toBeGreaterThan(0.15);
    expect(l.luminosite).toBeLessThan(0.6);
    expect(c.alertes.some((a) => /envers/.test(a.message))).toBe(false);
  });

  it('fait clignoter les LED tête-bêche à 1 Hz', () => {
    const c = new Circuit();
    const g = c.ajouter(new GenerateurAlternatif(6, 1, 1));
    const r = c.ajouter(new Resistance(330));
    const rouge = c.ajouter(new Led('rouge'));
    const verte = c.ajouter(new Led('verte'));
    c.relier(g, 0, r, 0);
    c.relier(r, 1, rouge, 0);
    c.relier(rouge, 0, verte, 1);
    c.relier(rouge, 1, verte, 0);
    c.relier(rouge, 1, g, 1);
    simuler(c, 0.25); // crête positive
    expect(rouge.luminosite).toBeGreaterThan(0.5);
    expect(verte.luminosite).toBeLessThan(0.05);
    simuler(c, 0.5); // crête négative (t = 0,75 s)
    expect(verte.luminosite).toBeGreaterThan(0.5);
    expect(rouge.luminosite).toBeLessThan(0.05);
  });

  it('signale un court-circuit en continu, sans clignotement aux passages par zéro', () => {
    const c = new Circuit();
    const g = c.ajouter(new GenerateurAlternatif(12, 50, 0.5));
    c.relier(g, 0, g, 1);
    let toujours = true;
    for (let k = 0; k < 60; k++) {
      c.pas(DT);
      if (k > 2) toujours &&= g.courtCircuit;
    }
    expect(toujours).toBe(true);
    expect(c.journal).toHaveLength(1);
    expect(c.journal[0].message).toMatch(/Court-circuit sur G1 : I eff/);
  });

  it('grille une LED sans résistance dès la première crête', () => {
    const c = new Circuit();
    const g = c.ajouter(new GenerateurAlternatif(6, 50, 1));
    const l = c.ajouter(new Led('bleue'));
    c.relier(g, 0, l, 0);
    c.relier(l, 1, g, 1);
    simuler(c, 0.1);
    expect(l.detruit).toBe(true);
  });

  it('se sauvegarde avec sa fréquence', () => {
    const c = new Circuit();
    c.ajouter(new GenerateurAlternatif(3.3, 2.5, 1));
    const copie = Circuit.charger(JSON.parse(JSON.stringify(c.serialiser())));
    const g = copie.composants[0] as GenerateurAlternatif;
    expect(g).toBeInstanceOf(GenerateurAlternatif);
    expect(g.num('frequence')).toBe(2.5);
    expect(g.num('tension')).toBe(3.3);
  });
});
