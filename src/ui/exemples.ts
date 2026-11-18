/**
 * Circuits d'exemple prêts à l'emploi (panneau « Commencez avec un circuit qui fonctionne »).
 */
import { Circuit } from '../moteur/circuit';
import { GenerateurAlternatif, Interrupteur, Led, Multimetre, Oscilloscope, Pile, Resistance, Wattmetre } from '../moteur/composants';

export const ROUGE = '#d62828';
export const NOIR = '#2b2b2b';
export const BLEU = '#1f6fd1';
export const VERT = '#2a9d48';
export const JAUNE = '#e9b10a';
export const ORANGE = '#f07f13';
export const COULEURS_FILS = [
  { valeur: ROUGE, libelle: 'Rouge' },
  { valeur: NOIR, libelle: 'Noir' },
  { valeur: BLEU, libelle: 'Bleu' },
  { valeur: VERT, libelle: 'Vert' },
  { valeur: JAUNE, libelle: 'Jaune' },
  { valeur: ORANGE, libelle: 'Orange' },
];

export interface Exemple {
  titre: string;
  description: string;
  creer: () => Circuit;
}

export const EXEMPLES: Exemple[] = [
  {
    titre: 'Allumer une LED',
    description: 'Pile 9 V, interrupteur, résistance de 330 Ω et LED rouge. Fermez l’interrupteur !',
    creer: () => {
      const c = new Circuit();
      const p = c.ajouter(new Pile(9, 1.5), 160, 260);
      const k = c.ajouter(new Interrupteur(false), 340, 140);
      const r = c.ajouter(new Resistance(330), 500, 140);
      const l = c.ajouter(new Led('rouge'), 620, 220);
      c.relier(p, '+', k, 0, ROUGE, [{ x: 100, y: 140 }]);
      c.relier(k, 1, r, 0, ROUGE);
      c.relier(r, 1, l, 0, BLEU, [{ x: 600, y: 140 }]);
      c.relier(l, 1, p, '−', NOIR, [{ x: 640, y: 320 }, { x: 220, y: 320 }]);
      return c;
    },
  },
  {
    titre: 'Pont diviseur et multimètres',
    description: 'R1 = 1 kΩ, R2 = 2 kΩ sous 12 V : le voltmètre lit 8 V, l’ampèremètre 4 mA.',
    creer: () => {
      const c = new Circuit();
      const p = c.ajouter(new Pile(12, 0.05), 140, 380);
      const a = c.ajouter(new Multimetre('numerique', 'A'), 240, 160);
      const r1 = c.ajouter(new Resistance(1000), 400, 300);
      const r2 = c.ajouter(new Resistance(2000), 520, 340);
      r2.rotation = 1;
      const v = c.ajouter(new Multimetre('analogique', 'V'), 700, 280);
      // Ampèremètre en série entre la pile et R1 : le courant entre par VΩA (à gauche)
      c.relier(p, '+', a, 'VΩA', ROUGE, [{ x: 80, y: 300 }, { x: 200, y: 300 }]);
      c.relier(a, 'COM', r1, 0, NOIR, [{ x: 280, y: 300 }]);
      c.relier(r1, 1, r2, 0, BLEU);
      c.relier(r2, 1, p, '−', NOIR);
      // Voltmètre en parallèle sur R2 : VΩA au point haut, COM au point bas
      c.relier(v, 'VΩA', r2, 0, ROUGE, [{ x: 600, y: 380 }, { x: 600, y: 300 }]);
      c.relier(v, 'COM', r2, 1, NOIR, [{ x: 740, y: 420 }, { x: 520, y: 420 }]);
      return c;
    },
  },
  {
    titre: 'LED sans résistance',
    description: 'Que se passe-t-il si on oublie la résistance de limitation ? Fermez l’interrupteur…',
    creer: () => {
      const c = new Circuit();
      const p = c.ajouter(new Pile(9, 1.5), 160, 260);
      const k = c.ajouter(new Interrupteur(false), 340, 140);
      const l = c.ajouter(new Led('verte'), 480, 220);
      c.relier(p, '+', k, 0, ROUGE, [{ x: 100, y: 140 }]);
      c.relier(k, 1, l, 0, BLEU, [{ x: 460, y: 140 }]);
      c.relier(l, 1, p, '−', NOIR, [{ x: 500, y: 320 }, { x: 220, y: 320 }]);
      return c;
    },
  },
  {
    titre: 'Court-circuit (à éviter !)',
    description: 'Un fil relie directement les bornes de la pile : alerte et chute de tension.',
    creer: () => {
      const c = new Circuit();
      // Voltmètre sous la pile : VΩA (gauche) vers +, COM (droite) vers −, sans croisement
      const p = c.ajouter(new Pile(9, 1.5), 360, 140);
      const k = c.ajouter(new Interrupteur(false), 360, 60);
      const v = c.ajouter(new Multimetre('numerique', 'V'), 360, 330);
      c.relier(p, '+', k, 0, ROUGE, [{ x: 300, y: 60 }]);
      c.relier(k, 1, p, '−', NOIR, [{ x: 420, y: 60 }]);
      c.relier(v, 'VΩA', p, '+', ROUGE, [{ x: 320, y: 470 }, { x: 260, y: 470 }, { x: 260, y: 140 }]);
      c.relier(v, 'COM', p, '−', NOIR, [{ x: 400, y: 470 }, { x: 460, y: 470 }, { x: 460, y: 140 }]);
      return c;
    },
  },
  {
    titre: 'Générateur alternatif et LED tête-bêche',
    description:
      'Générateur 6 V à 1 Hz : les deux LED s’allument chacune à leur tour. Passez à 50 Hz : elles paraissent toutes deux allumées. Le voltmètre V∿ mesure la tension aux bornes de R.',
    creer: () => {
      const c = new Circuit();
      const g = c.ajouter(new GenerateurAlternatif(6, 1, 1), 160, 400);
      const r = c.ajouter(new Resistance(330), 360, 300);
      const l1 = c.ajouter(new Led('rouge'), 520, 360);
      const l2 = c.ajouter(new Led('verte'), 520, 460);
      l2.rotation = 2; // montée à l'envers de L1
      // Voltmètre V∿ au-dessus de R : ses deux pointes descendent droit sur la résistance
      const v = c.ajouter(new Multimetre('numerique', 'Vac'), 360, 120);
      c.relier(g, 0, r, 0, ORANGE, [{ x: 100, y: 300 }]);
      c.relier(r, 1, l1, 0, BLEU, [{ x: 500, y: 300 }]);
      c.relier(l1, 0, l2, 1, BLEU);
      c.relier(l1, 1, l2, 0, VERT);
      c.relier(l2, 0, g, 1, NOIR, [{ x: 540, y: 520 }, { x: 220, y: 520 }]);
      c.relier(v, 'VΩA', r, 0, ROUGE);
      c.relier(v, 'COM', r, 1, NOIR);
      return c;
    },
  },
  {
    titre: 'Oscilloscope : période et fréquence',
    description:
      'Générateur 6 V / 50 Hz sur une résistance. Comptez les divisions d’une période (× TIME/DIV) ou placez T1 et T2 sur deux crêtes : f = 1 / T.',
    creer: () => {
      const c = new Circuit();
      const o = c.ajouter(new Oscilloscope(), 300, 300);
      const g = c.ajouter(new GenerateurAlternatif(6, 50, 1), 760, 300);
      g.rotation = 1;
      const r = c.ajouter(new Resistance(1000), 660, 300);
      r.rotation = 1;
      o.ecrire('t1', 1); // première crête (T/4 = 5 ms)
      o.ecrire('t2', 5); // crête suivante : ΔT = 4 div × 5 ms = 20 ms
      c.relier(g, 0, r, 0, ORANGE, [{ x: 760, y: 200 }, { x: 660, y: 200 }]);
      c.relier(r, 1, g, 1, NOIR, [{ x: 660, y: 400 }, { x: 760, y: 400 }]);
      c.relier(o, 'CH1', r, 0, JAUNE, [{ x: 460, y: 120 }, { x: 640, y: 120 }, { x: 640, y: 260 }]);
      c.relier(o, 'Masse', r, 1, NOIR, [{ x: 600, y: 140 }, { x: 600, y: 340 }]);
      return c;
    },
  },
  {
    titre: 'Puissance au wattmètre',
    description: 'P = U × I dans une résistance de 470 Ω alimentée en 9 V.',
    creer: () => {
      const c = new Circuit();
      const p = c.ajouter(new Pile(9, 1.5), 140, 300);
      const w = c.ajouter(new Wattmetre(), 360, 140);
      const r = c.ajouter(new Resistance(470, 0.25), 360, 340);
      c.relier(p, '+', w, 'I entrée', ROUGE, [{ x: 80, y: 220 }, { x: 300, y: 220 }]);
      c.relier(w, 'I sortie', r, 0, BLEU, [{ x: 340, y: 260 }, { x: 320, y: 260 }]);
      c.relier(r, 1, p, '−', NOIR, [{ x: 400, y: 420 }, { x: 200, y: 420 }]);
      c.relier(w, 'U +', r, 0, ROUGE, [{ x: 380, y: 280 }, { x: 300, y: 280 }, { x: 300, y: 340 }]);
      c.relier(w, 'U −', r, 1, NOIR, [{ x: 420, y: 280 }, { x: 400, y: 280 }]);
      return c;
    },
  },
];
