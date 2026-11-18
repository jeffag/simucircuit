import { describe, expect, it } from 'vitest';
import { Circuit } from '../src/moteur/circuit';
import { Interrupteur, Led, Multimetre, Pile, Resistance, Wattmetre } from '../src/moteur/composants';
import { resoudreLineaire } from '../src/moteur/algebre';

const DT = 1 / 60; // un pas d'animation à 60 images par seconde

describe('Algèbre linéaire', () => {
  it('résout un système 2×2', () => {
    // 2x + y = 5 ; x − y = 1  →  x = 2, y = 1
    const x = resoudreLineaire(Float64Array.from([2, 1, 1, -1]), Float64Array.from([5, 1]), 2)!;
    expect(x[0]).toBeCloseTo(2, 12);
    expect(x[1]).toBeCloseTo(1, 12);
  });
  it('détecte une matrice singulière', () => {
    expect(resoudreLineaire(Float64Array.from([1, 2, 2, 4]), Float64Array.from([1, 2]), 2)).toBeNull();
  });
});

describe('Pont diviseur de tension', () => {
  function pont() {
    const c = new Circuit();
    const p = c.ajouter(new Pile(12, 0));
    const r1 = c.ajouter(new Resistance(1000));
    const r2 = c.ajouter(new Resistance(2000));
    c.relier(p, '+', r1, 0);
    c.relier(r1, 1, r2, 0);
    c.relier(r2, 1, p, '−');
    return { c, p, r1, r2 };
  }

  it('donne Us = E × R2 / (R1 + R2) = 8 V', () => {
    const { c, r1, r2 } = pont();
    c.pas(DT);
    expect(c.erreur).toBeNull();
    expect(r2.tension).toBeCloseTo(8, 4);
    expect(r1.tension).toBeCloseTo(4, 4);
    expect(r1.courant).toBeCloseTo(0.004, 7); // I = 12 / 3000
  });

  it('respecte la loi des nœuds dans chaque fil', () => {
    const { c } = pont();
    c.pas(DT);
    for (const fil of c.fils) expect(Math.abs(fil.courant)).toBeCloseTo(0.004, 6);
  });

  it('se mesure au voltmètre et à l’ampèremètre', () => {
    const c = new Circuit();
    const p = c.ajouter(new Pile(12, 0));
    const r1 = c.ajouter(new Resistance(1000));
    const r2 = c.ajouter(new Resistance(2000));
    const v = c.ajouter(new Multimetre('numerique', 'V'));
    const a = c.ajouter(new Multimetre('numerique', 'A'));
    // Ampèremètre en série entre la pile et R1
    c.relier(p, '+', a, 'VΩA');
    c.relier(a, 'COM', r1, 0);
    c.relier(r1, 1, r2, 0);
    c.relier(r2, 1, p, '−');
    // Voltmètre en parallèle sur R2
    c.relier(v, 'VΩA', r2, 0);
    c.relier(v, 'COM', r2, 1);
    c.pas(DT);
    expect(v.lecture).toBeCloseTo(8, 2);
    expect(a.lecture).toBeCloseTo(0.004, 5);
    expect(v.affichage()).toBe('7,999 V');
  });

  it('mesure une résistance à l’ohmmètre', () => {
    const c = new Circuit();
    const r = c.ajouter(new Resistance(4700));
    const m = c.ajouter(new Multimetre('numerique', 'ohm'));
    c.relier(m, 'VΩA', r, 0);
    c.relier(m, 'COM', r, 1);
    c.pas(DT);
    expect(m.lecture).toBeCloseTo(4700, 0);
    // Pointes en l'air : hors calibre
    c.fils = [];
    c.pas(DT);
    expect(m.affichage()).toBe('OL');
  });
});

describe('LED', () => {
  it('s’allume avec une résistance de limitation (9 V, 330 Ω)', () => {
    const c = new Circuit();
    const p = c.ajouter(new Pile(9, 0.5));
    const r = c.ajouter(new Resistance(330));
    const l = c.ajouter(new Led('rouge'));
    c.relier(p, '+', r, 0);
    c.relier(r, 1, l, 0);
    c.relier(l, 1, p, '−');
    for (let k = 0; k < 120; k++) c.pas(DT); // 2 secondes
    expect(l.detruit).toBe(false);
    // I ≈ (9 − 1,9) / 330 ≈ 21 mA
    expect(l.courant).toBeGreaterThan(0.018);
    expect(l.courant).toBeLessThan(0.024);
    expect(l.tension).toBeGreaterThan(1.8);
    expect(l.tension).toBeLessThan(2.1);
    expect(l.luminosite).toBeGreaterThan(0.8);
    expect(c.alertes.filter((a) => a.niveau === 'danger')).toHaveLength(0);
  });

  it('grille sans résistance de limitation, puis ne conduit plus', () => {
    const c = new Circuit();
    const p = c.ajouter(new Pile(9, 0.5));
    const l = c.ajouter(new Led('rouge'));
    c.relier(p, '+', l, 0);
    c.relier(l, 1, p, '−');
    c.pas(DT);
    expect(l.detruit).toBe(true);
    expect(c.journal.at(-1)?.message).toMatch(/a grillé : surintensité/);
    expect(c.journal.at(-1)?.niveau).toBe('danger');
    c.pas(DT);
    expect(Math.abs(l.courant)).toBeLessThan(1e-9);
    expect(l.luminosite).toBe(0);
    // Réparation
    l.reparer();
    expect(l.detruit).toBe(false);
  });

  it('reste éteinte et signalée quand elle est montée à l’envers', () => {
    const c = new Circuit();
    const p = c.ajouter(new Pile(9, 0.5));
    const r = c.ajouter(new Resistance(330));
    const l = c.ajouter(new Led('verte'));
    c.relier(p, '+', r, 0);
    c.relier(r, 1, l, 1); // vers la cathode
    c.relier(l, 0, p, '−');
    c.pas(DT);
    expect(l.detruit).toBe(false);
    expect(Math.abs(l.courant)).toBeLessThan(1e-6);
    expect(l.inverse).toBe(true);
    expect(c.alertes.some((a) => a.niveau === 'info' && /envers/.test(a.message))).toBe(true);
  });

  it('chauffe progressivement en légère surintensité avant de griller', () => {
    const c = new Circuit();
    const p = c.ajouter(new Pile(9, 0.5));
    const r = c.ajouter(new Resistance(180)); // ≈ 38 mA > 30 mA
    const l = c.ajouter(new Led('rouge'));
    c.relier(p, '+', r, 0);
    c.relier(r, 1, l, 0);
    c.relier(l, 1, p, '−');
    c.pas(DT);
    expect(l.detruit).toBe(false);
    expect(l.surcharge).toBe(true);
    expect(c.alertes.some((a) => a.niveau === 'avertissement')).toBe(true);
    for (let k = 0; k < 600 && !l.detruit; k++) c.pas(DT);
    expect(l.detruit).toBe(true);
  });
});

describe('Court-circuit', () => {
  it('est détecté quand un fil relie directement les bornes de la pile', () => {
    const c = new Circuit();
    const p = c.ajouter(new Pile(9, 1.5));
    const r = c.ajouter(new Resistance(1000));
    c.relier(p, '+', r, 0);
    c.relier(r, 1, p, '−');
    const court = c.relier(p, '+', p, '−');
    c.pas(DT);
    expect(p.courtCircuit).toBe(true);
    expect(p.courant).toBeCloseTo(9 / 1.5, 3); // limité par la résistance interne
    expect(Math.abs(p.tension)).toBeLessThan(1e-6); // chute de tension
    expect(c.alertes.some((a) => a.niveau === 'danger' && /Court-circuit/.test(a.message))).toBe(true);
    expect(c.journal).toHaveLength(1);
    expect(Math.abs(court.courant)).toBeCloseTo(6, 3);
    // Retrait du fil : fin du court-circuit
    c.supprimerFil(court.id);
    c.pas(DT);
    expect(p.courtCircuit).toBe(false);
  });

  it('est détecté sous le seuil critique de résistance', () => {
    const c = new Circuit();
    const p = c.ajouter(new Pile(12, 0.05));
    const r = c.ajouter(new Resistance(0.1, 100));
    c.relier(p, '+', r, 0);
    c.relier(r, 1, p, '−');
    c.pas(DT);
    expect(p.courtCircuit).toBe(true);
    r.ecrire('valeur', 100);
    c.pas(DT);
    expect(p.courtCircuit).toBe(false);
  });

  it('fait fondre le fusible d’un ampèremètre branché en parallèle', () => {
    const c = new Circuit();
    const p = c.ajouter(new Pile(12, 0.05));
    const a = c.ajouter(new Multimetre('numerique', 'A'));
    c.relier(p, '+', a, 'VΩA');
    c.relier(a, 'COM', p, '−');
    c.pas(DT);
    expect(p.courtCircuit).toBe(true);
    expect(a.detruit).toBe(true);
    expect(a.affichage()).toBe('FUSE');
    c.pas(DT);
    expect(p.courtCircuit).toBe(false);
  });
});

describe('Autres composants', () => {
  it('interrupteur ouvert : aucun courant ; fermé : la LED s’allume', () => {
    const c = new Circuit();
    const p = c.ajouter(new Pile(9, 0.5));
    const k = c.ajouter(new Interrupteur(false));
    const r = c.ajouter(new Resistance(470));
    const l = c.ajouter(new Led('bleue'));
    c.relier(p, '+', k, 0);
    c.relier(k, 1, r, 0);
    c.relier(r, 1, l, 0);
    c.relier(l, 1, p, '−');
    c.pas(DT);
    expect(Math.abs(l.courant)).toBeLessThan(1e-9);
    k.basculer();
    c.pas(DT);
    expect(l.courant).toBeGreaterThan(0.01);
  });

  it('wattmètre : P = U × I sur une résistance de 1 kΩ sous 10 V', () => {
    const c = new Circuit();
    const p = c.ajouter(new Pile(10, 0));
    const r = c.ajouter(new Resistance(1000));
    const w = c.ajouter(new Wattmetre());
    c.relier(p, '+', w, 'I entrée');
    c.relier(w, 'I sortie', r, 0);
    c.relier(r, 1, p, '−');
    c.relier(w, 'U +', r, 0);
    c.relier(w, 'U −', r, 1);
    c.pas(DT);
    expect(w.puissance).toBeCloseTo(0.1, 4);
    expect(r.puissance).toBeCloseTo(0.1, 4);
  });

  it('une résistance sous-dimensionnée brûle (P > 10 × Pmax)', () => {
    const c = new Circuit();
    const p = c.ajouter(new Pile(9, 0.5));
    const r = c.ajouter(new Resistance(10, 0.25));
    c.relier(p, '+', r, 0);
    c.relier(r, 1, p, '−');
    c.pas(DT);
    expect(r.detruit).toBe(true);
    expect(c.journal.at(-1)?.message).toMatch(/a brûlé/);
  });

  it('sérialise puis recharge un circuit à l’identique', () => {
    const c = new Circuit();
    const p = c.ajouter(new Pile(4.5, 0.5));
    const r = c.ajouter(new Resistance(100));
    c.relier(p, '+', r, 0, '#e02020', [{ x: 0, y: -40 }]);
    c.relier(r, 1, p, '−');
    const copie = Circuit.charger(JSON.parse(JSON.stringify(c.serialiser())));
    copie.pas(DT);
    expect(copie.composants).toHaveLength(2);
    expect(copie.fils[0].points).toEqual([{ x: 0, y: -40 }]);
    expect(copie.composants[1].courant).toBeCloseTo(4.5 / 100.5, 6);
  });

  it('reste rapide : 1 000 pas d’un circuit à LED en moins d’une seconde', () => {
    const c = new Circuit();
    for (let k = 0; k < 5; k++) {
      const p = c.ajouter(new Pile(9, 0.5));
      const r = c.ajouter(new Resistance(330));
      const l = c.ajouter(new Led('rouge'));
      c.relier(p, '+', r, 0);
      c.relier(r, 1, l, 0);
      c.relier(l, 1, p, '−');
    }
    const t0 = performance.now();
    for (let k = 0; k < 1000; k++) c.pas(DT);
    expect(performance.now() - t0).toBeLessThan(1000);
  });
});
