/**
 * Composants électroniques orientés objet.
 *
 * Chaque composant :
 *  - déclare ses bornes (coordonnées locales, alignées sur la grille de 20 px) ;
 *  - « tamponne » (stamp) sa contribution dans le système MNA ;
 *  - après résolution, calcule ses grandeurs (U, I, P) et son état (allumé, grillé…).
 *
 * Ce module ne dépend d'aucune API du navigateur : il est testé avec Vitest sous Node.
 */
import { SystemeMNA } from './systeme';
import { formaterValeur as f } from './format';

export type TypeComposant =
  | 'pile'
  | 'generateur'
  | 'resistance'
  | 'led'
  | 'interrupteur'
  | 'poussoir'
  | 'multimetre'
  | 'wattmetre'
  | 'oscilloscope';

export type ValeurParam = number | string | boolean;
export type NiveauAlerte = 'info' | 'avertissement' | 'danger';

export interface DefBorne {
  nom: string;
  x: number;
  y: number;
  polarite?: 'plus' | 'moins';
}

/** Description d'une propriété modifiable dans le panneau « Propriétés ». */
export interface Propriete {
  cle: string;
  libelle: string;
  type: 'nombre' | 'choix' | 'case';
  unite?: string;
  min?: number;
  max?: number;
  choix?: { valeur: string; libelle: string }[];
  aide?: string;
  /** Curseur de réglage rapide affiché sous le champ. */
  curseur?: { min: number; max: number; pas: number; log?: boolean };
}

/** Accès aux grandeurs d'une solution, en indices locaux au composant. */
export interface Acces {
  /** Tension du nœud local i (bornes, puis nœuds internes), par rapport à la masse. */
  v(i: number): number;
  /** Courant de la branche locale k. */
  ib(k: number): number;
}

/** Canal par lequel un composant signale son état au circuit. */
export interface Rapport {
  /** Seuil de résistance externe en dessous duquel on parle de court-circuit (Ω). */
  readonly seuilCourtCircuit: number;
  /** Vrai si le circuit contient une source alternative (les mesures sont alors moyennées). */
  readonly regimeVariable: boolean;
  /** Alerte d'état, valable pour ce pas de calcul seulement. */
  alerte(niveau: NiveauAlerte, message: string, c: Composant): void;
  /** Événement ponctuel, conservé dans le journal (ex. : « la LED a grillé »). */
  evenement(niveau: NiveauAlerte, message: string, c: Composant): void;
}

export interface DonneesComposant {
  type: TypeComposant;
  id: string;
  nom: string;
  x: number;
  y: number;
  rotation: number;
  miroir: boolean;
  params: Record<string, ValeurParam>;
  detruit: boolean;
}

let compteur = 0;
export function nouvelId(prefixe = 'c'): string {
  return `${prefixe}${Date.now().toString(36)}${(compteur++).toString(36)}`;
}

export abstract class Composant {
  abstract readonly type: TypeComposant;
  /** Préfixe du repère automatique (R1, L1, P1…). */
  abstract readonly prefixe: string;
  abstract readonly libelleType: string;
  /** Les appareils de mesure restent droits pour rester lisibles. */
  readonly pivotable: boolean = true;

  id = nouvelId();
  nom = '';
  x = 0;
  y = 0;
  /** Quart de tour : 0, 1, 2 ou 3. */
  rotation = 0;
  miroir = false;
  params: Record<string, ValeurParam> = {};

  /** Composant hors d'usage (LED grillée, résistance brûlée, fusible fondu…). */
  detruit = false;
  /** Échauffement cumulé : 0 = froid, 1 = destruction. */
  echauffement = 0;
  /** Le composant est en surcharge pendant ce pas (affichage). */
  surcharge = false;
  /** Vrai si la dernière linéarisation a dû limiter le pas de Newton (pas encore convergé). */
  limite = false;

  // Grandeurs instantanées calculées à chaque pas
  tension = 0;
  courant = 0;
  puissance = 0;
  // Grandeurs moyennées (calculées par le circuit) : valeurs efficaces et puissance moyenne.
  // En régime continu elles valent simplement |U|, |I| et P.
  tensionEff = 0;
  courantEff = 0;
  puissanceMoy = 0;
  u2 = 0;
  i2 = 0;

  abstract bornes(): DefBorne[];
  nbNoeudsInternes(): number {
    return 0;
  }
  nbBranches(): number {
    return 0;
  }
  nonLineaire(): boolean {
    return false;
  }
  /** Reçoit l'instant de simulation (s) avant chaque résolution (sources variables). */
  fixerTemps(_t: number): void {}

  /**
   * Ajoute la contribution du composant au système.
   * @param n indices globaux des nœuds (bornes puis nœuds internes), -1 = masse
   * @param br indices globaux des branches
   * @param prec itéré précédent de Newton-Raphson (null à la première itération)
   */
  abstract stamp(sys: SystemeMNA, n: number[], br: number[], prec: Acces | null): void;

  /** Courant entrant dans le composant par chacune de ses bornes (somme nulle). */
  abstract courantsBornes(a: Acces): number[];

  /** Met à jour les grandeurs et l'état après résolution. */
  mettreAJour(a: Acces, _dt: number, _r: Rapport): void {
    this.tension = a.v(0) - a.v(1);
    this.courant = this.courantsBornes(a)[0];
    this.puissance = this.tension * this.courant;
  }

  proprietes(): Propriete[] {
    return [];
  }

  ecrire(cle: string, valeur: ValeurParam): void {
    this.params[cle] = valeur;
  }

  num(cle: string): number {
    return Number(this.params[cle]);
  }

  reparer(): void {
    this.detruit = false;
    this.echauffement = 0;
    this.surcharge = false;
  }

  /** Texte court affiché à côté du composant sur la plaque. */
  etiquette(): string {
    return this.nom;
  }

  serialiser(): DonneesComposant {
    return {
      type: this.type,
      id: this.id,
      nom: this.nom,
      x: this.x,
      y: this.y,
      rotation: this.rotation,
      miroir: this.miroir,
      params: { ...this.params },
      detruit: this.detruit,
    };
  }

  /** Thermique simplifiée commune : échauffement proportionnel au dépassement. */
  protected chauffer(rapportDepassement: number, dt: number, vitesse: number): void {
    if (rapportDepassement > 1) this.echauffement += (rapportDepassement - 1) * dt * vitesse;
    else this.echauffement = Math.max(0, this.echauffement - dt * 0.3);
    // Encore chaud = toujours signalé (évite le clignotement en alternatif)
    this.surcharge = rapportDepassement > 1 || this.echauffement > 0.05;
  }
}

/* ------------------------------------------------------------------ */
/* Pile / batterie : f.é.m. E en série avec une résistance interne r   */
/* ------------------------------------------------------------------ */
export class Pile extends Composant {
  readonly type: TypeComposant = 'pile';
  readonly prefixe: string = 'P';
  readonly libelleType: string = 'Pile';
  /** Court-circuit détecté à ce pas. */
  courtCircuit = false;
  /** En alternatif, le courant s'annule deux fois par période : on maintient l'alerte un instant. */
  private maintienCC = 0;
  private messageCC = '';

  constructor(tension = 9, rint = 0.5) {
    super();
    this.params = { tension, rint };
  }

  bornes(): DefBorne[] {
    return [
      { nom: '+', x: -60, y: 0, polarite: 'plus' },
      { nom: '−', x: 60, y: 0, polarite: 'moins' },
    ];
  }
  nbBranches(): number {
    return 1;
  }
  stamp(sys: SystemeMNA, n: number[], br: number[]): void {
    sys.sourceTension(n[0], n[1], br[0], this.fem(), Math.max(1e-6, this.num('rint')));
  }
  /** Force électromotrice à l'instant courant. */
  fem(): number {
    return this.num('tension');
  }
  /** Rappel de la consigne dans les messages. */
  protected consigne(): string {
    return `E = ${f(this.num('tension'), 'V')}`;
  }
  courantsBornes(a: Acces): number[] {
    const j = a.ib(0); // de + vers − à travers la pile
    return [j, -j];
  }
  mettreAJour(a: Acces, dt: number, r: Rapport): void {
    const debite = -a.ib(0); // courant sortant par la borne +
    this.tension = a.v(0) - a.v(1);
    this.courant = debite;
    this.puissance = this.tension * debite;
    // Résistance vue par la source : |U| / |I|. Sous le seuil critique → court-circuit.
    const i = Math.abs(debite);
    const rExterne = i > 1e-9 ? Math.abs(this.tension) / i : Infinity;
    const detecte = i > 0.05 && rExterne < r.seuilCourtCircuit;
    const avant = this.courtCircuit;
    if (detecte) {
      this.maintienCC = r.regimeVariable ? 0.25 : 0;
      const iTexte = r.regimeVariable
        ? `I eff = ${f(Math.max(this.courantEff, i / Math.SQRT2), 'A')}`
        : `I = ${f(i, 'A')}`;
      const uTexte = r.regimeVariable ? f(this.tensionEff, 'V') : f(this.tension, 'V');
      this.messageCC = `Court-circuit sur ${this.nom} : ${iTexte}, tension aux bornes effondrée à ${uTexte} (${this.consigne()}).`;
    } else this.maintienCC = Math.max(0, this.maintienCC - dt);
    this.courtCircuit = detecte || this.maintienCC > 0;
    if (this.courtCircuit) {
      r.alerte('danger', this.messageCC, this);
      if (!avant) r.evenement('danger', this.messageCC, this);
    }
  }
  proprietes(): Propriete[] {
    return [
      {
        cle: 'tension',
        libelle: 'Tension nominale (f.é.m.)',
        type: 'nombre',
        unite: 'V',
        min: 0,
        max: 1000,
        curseur: { min: 0, max: 24, pas: 0.5 },
      },
      {
        cle: 'rint',
        libelle: 'Résistance interne',
        type: 'nombre',
        unite: 'Ω',
        min: 0,
        max: 1e3,
        aide: 'Limite le courant en cas de court-circuit (I = E / r).',
      },
    ];
  }
  etiquette(): string {
    return `${this.nom} · ${f(this.num('tension'), 'V', 3, true)}`;
  }
}

/* ------------------------------------------------------------------ */
/* Générateur de signaux (GBF) : sinusoïdal, carré ou triangulaire     */
/*   U est la valeur efficace réglée ; la valeur crête dépend de la     */
/*   forme : Û = U·√2 (sinus), U (carré), U·√3 (triangle).             */
/* ------------------------------------------------------------------ */
export type FormeOnde = 'sinus' | 'carre' | 'triangle';
export const FORMES_ONDE: { valeur: FormeOnde; libelle: string; facteurCrete: number }[] = [
  { valeur: 'sinus', libelle: 'Sinusoïdal', facteurCrete: Math.SQRT2 },
  { valeur: 'carre', libelle: 'Carré', facteurCrete: 1 },
  { valeur: 'triangle', libelle: 'Triangulaire', facteurCrete: Math.sqrt(3) },
];
/** Fréquence maximale du générateur (Hz). */
export const FREQUENCE_MAX = 1000;

/**
 * Forme d'onde normalisée (crête = 1) en fonction de la phase p ∈ [0, 2π[.
 * Les trois formes partent de 0 (ou du front montant) à p = 0 et sont
 * positives sur la première demi-période.
 */
export function onde(forme: FormeOnde, p: number): number {
  switch (forme) {
    case 'carre':
      return p < Math.PI ? 1 : -1;
    case 'triangle': {
      const q = p / (Math.PI / 2); // 0..4 quarts de période
      return q < 1 ? q : q < 3 ? 2 - q : q - 4;
    }
    default:
      return Math.sin(p);
  }
}

export class GenerateurAlternatif extends Pile {
  readonly type: TypeComposant = 'generateur';
  readonly prefixe: string = 'G';
  readonly libelleType: string = 'Générateur de signaux';
  private e = 0;
  /** Phase actuelle dans la période, entre 0 et 2π. */
  phase = 0;

  constructor(tension = 6, frequence = 50, rint = 1, forme: FormeOnde = 'sinus') {
    super(tension, rint);
    this.params = { forme, tension, frequence, rint };
  }
  get forme(): FormeOnde {
    const f = this.params.forme as FormeOnde;
    return FORMES_ONDE.some((x) => x.valeur === f) ? f : 'sinus';
  }
  bornes(): DefBorne[] {
    // Pas de polarité imposée : la tension change de signe à chaque alternance
    return [
      { nom: '1', x: -60, y: 0 },
      { nom: '2', x: 60, y: 0 },
    ];
  }
  fixerTemps(t: number): void {
    const tours = this.num('frequence') * t;
    this.phase = 2 * Math.PI * (tours - Math.floor(tours));
    this.e = this.crete() * onde(this.forme, this.phase);
  }
  fem(): number {
    return this.e;
  }
  /** Valeur crête Û (selon la forme d'onde). */
  crete(): number {
    const k = FORMES_ONDE.find((x) => x.valeur === this.forme)!.facteurCrete;
    return this.num('tension') * k;
  }
  ecrire(cle: string, valeur: ValeurParam): void {
    this.params[cle] = cle === 'frequence' ? Math.min(FREQUENCE_MAX, Number(valeur)) : valeur;
  }
  protected consigne(): string {
    return `U eff = ${f(this.num('tension'), 'V')}, f = ${f(this.num('frequence'), 'Hz', 3, true)}`;
  }
  proprietes(): Propriete[] {
    return [
      {
        cle: 'forme',
        libelle: 'Forme du signal',
        type: 'choix',
        choix: FORMES_ONDE.map(({ valeur, libelle }) => ({ valeur, libelle })),
      },
      {
        cle: 'tension',
        libelle: 'Tension efficace U',
        type: 'nombre',
        unite: 'V',
        min: 0,
        max: 1000,
        curseur: { min: 0, max: 24, pas: 0.1 },
        aide: 'Valeur crête Û = U × √2 (sinus), U (carré), U × √3 (triangle).',
      },
      {
        cle: 'frequence',
        libelle: 'Fréquence f',
        type: 'nombre',
        unite: 'Hz',
        min: 0.01,
        max: FREQUENCE_MAX,
        curseur: { min: 0.5, max: FREQUENCE_MAX, pas: 0.5, log: true },
        aide: 'Jusqu’à 1 kHz. Réglez 1 Hz pour voir les alternances à l’œil nu.',
      },
      { cle: 'rint', libelle: 'Résistance interne', type: 'nombre', unite: 'Ω', min: 0, max: 1e3 },
    ];
  }
  etiquette(): string {
    const forme = { sinus: '~', carre: ' carré', triangle: ' triangle' }[this.forme];
    return `${this.nom} · ${f(this.num('tension'), 'V', 3, true)}${forme} ${f(this.num('frequence'), 'Hz', 3, true)}`;
  }
}

/* ------------------------------------------------------------------ */
/* Résistance                                                          */
/* ------------------------------------------------------------------ */
export class Resistance extends Composant {
  readonly type = 'resistance';
  readonly prefixe = 'R';
  readonly libelleType = 'Résistance';

  constructor(valeur = 330, pmax = 0.25) {
    super();
    this.params = { valeur, pmax };
  }
  bornes(): DefBorne[] {
    return [
      { nom: 'A', x: -40, y: 0 },
      { nom: 'B', x: 40, y: 0 },
    ];
  }
  private g(): number {
    return this.detruit ? 0 : 1 / Math.max(1e-3, this.num('valeur'));
  }
  stamp(sys: SystemeMNA, n: number[]): void {
    const g = this.g();
    if (g > 0) sys.conductance(n[0], n[1], g);
  }
  courantsBornes(a: Acces): number[] {
    const i = (a.v(0) - a.v(1)) * this.g();
    return [i, -i];
  }
  mettreAJour(a: Acces, dt: number, r: Rapport): void {
    super.mettreAJour(a, dt, r);
    if (this.detruit) return;
    const pmax = this.num('pmax');
    const p = Math.abs(this.puissance);
    if (p > 10 * pmax) this.echauffement = 1;
    else this.chauffer(p / pmax, dt, 0.5);
    if (this.surcharge && this.echauffement < 1) {
      r.alerte(
        'avertissement',
        `${this.nom} surchauffe (${Math.round(this.echauffement * 100)} %) : ` +
          `P = ${f(r.regimeVariable ? Math.abs(this.puissanceMoy) : p, 'W')}, Pmax = ${f(pmax, 'W')}.`,
        this,
      );
    }
    if (this.echauffement >= 1) {
      this.detruit = true;
      this.surcharge = false;
      r.evenement(
        'danger',
        `${this.nom} a brûlé : puissance dissipée P = U × I = ${f(p, 'W')}, ` +
          `supérieure à sa puissance maximale (${f(pmax, 'W')}).`,
        this,
      );
    }
  }
  proprietes(): Propriete[] {
    return [
      { cle: 'valeur', libelle: 'Résistance', type: 'nombre', unite: 'Ω', min: 0.001, max: 1e9 },
      {
        cle: 'pmax',
        libelle: 'Puissance maximale',
        type: 'choix',
        unite: 'W',
        choix: [
          { valeur: '0.125', libelle: '1/8 W' },
          { valeur: '0.25', libelle: '1/4 W' },
          { valeur: '0.5', libelle: '1/2 W' },
          { valeur: '1', libelle: '1 W' },
          { valeur: '5', libelle: '5 W' },
        ],
      },
    ];
  }
  ecrire(cle: string, valeur: ValeurParam): void {
    this.params[cle] = cle === 'pmax' ? Number(valeur) : valeur;
  }
  etiquette(): string {
    return `${this.nom} · ${f(this.num('valeur'), 'Ω', 3, true)}`;
  }
}

/* ------------------------------------------------------------------ */
/* LED : diode de Shockley + résistance série, résolue par Newton      */
/* ------------------------------------------------------------------ */
export const COULEURS_LED: Record<string, { libelle: string; vf: number; css: string }> = {
  rouge: { libelle: 'Rouge', vf: 1.8, css: '#ff2a2a' },
  orange: { libelle: 'Orange', vf: 2.0, css: '#ff8a1c' },
  jaune: { libelle: 'Jaune', vf: 2.1, css: '#ffd81c' },
  verte: { libelle: 'Verte', vf: 2.2, css: '#2bff4a' },
  bleue: { libelle: 'Bleue', vf: 3.0, css: '#2f7dff' },
  blanche: { libelle: 'Blanche', vf: 3.1, css: '#f4f8ff' },
};

const VT = 0.025852; // tension thermique à 27 °C
const N_LED = 2; // coefficient d'idéalité
const RS_LED = 5; // résistance série interne (Ω)

/** Limitation du pas de Newton sur une jonction (algorithme « pnjlim » de SPICE). */
export function limiterJonction(vNouveau: number, vAncien: number, nVt: number, vCritique: number): number {
  if (vNouveau > vCritique && Math.abs(vNouveau - vAncien) > 2 * nVt) {
    if (vAncien > 0) {
      const arg = 1 + (vNouveau - vAncien) / nVt;
      return arg > 0 ? vAncien + nVt * Math.log(arg) : vCritique;
    }
    return nVt * Math.log(vNouveau / nVt);
  }
  return vNouveau;
}

export class Led extends Composant {
  readonly type = 'led';
  readonly prefixe = 'L';
  readonly libelleType = 'LED';
  /** Tension de jonction utilisée à la dernière linéarisation (démarrage à chaud). */
  private vdPrec = 0;
  /** Luminosité relative : 1 = courant nominal. */
  luminosite = 0;
  inverse = false;

  constructor(couleur = 'rouge') {
    super();
    this.params = { couleur, vf: COULEURS_LED[couleur]?.vf ?? 2, inom: 0.02, ifmax: 0.03 };
  }
  bornes(): DefBorne[] {
    return [
      { nom: 'Anode (+)', x: -20, y: 20, polarite: 'plus' },
      { nom: 'Cathode (−)', x: 20, y: 20, polarite: 'moins' },
    ];
  }
  nbNoeudsInternes(): number {
    return 1; // nœud entre la résistance série et la jonction
  }
  nonLineaire(): boolean {
    return !this.detruit;
  }
  /** Courant de saturation choisi pour que Vd = seuil de conduction au courant nominal. */
  private courantSaturation(): number {
    return this.num('inom') / (Math.exp(this.num('vf') / (N_LED * VT)) - 1);
  }
  stamp(sys: SystemeMNA, n: number[], _br: number[], prec: Acces | null): void {
    this.limite = false;
    if (this.detruit) return; // LED grillée = circuit ouvert
    const nVt = N_LED * VT;
    const is = this.courantSaturation();
    const vCrit = nVt * Math.log(nVt / (Math.SQRT2 * is));
    const vdBrut = prec ? prec.v(2) - prec.v(1) : this.vdPrec;
    const vd = limiterJonction(vdBrut, this.vdPrec, nVt, vCrit);
    this.limite = Math.abs(vd - vdBrut) > 1e-9;
    this.vdPrec = vd;
    const e = Math.exp(Math.min(vd / nVt, 80));
    const id = is * (e - 1);
    const gd = (is * e) / nVt + 1e-12;
    sys.conductance(n[0], n[2], 1 / RS_LED);
    // Modèle compagnon : conductance gd en parallèle avec une source de courant
    sys.conductance(n[2], n[1], gd);
    sys.sourceCourant(n[2], n[1], id - gd * vd);
  }
  courantsBornes(a: Acces): number[] {
    if (this.detruit) return [0, 0];
    const i = (a.v(0) - a.v(2)) / RS_LED;
    return [i, -i];
  }
  mettreAJour(a: Acces, dt: number, r: Rapport): void {
    super.mettreAJour(a, dt, r);
    const ifmax = this.num('ifmax');
    const i = this.courant;
    // L'œil moyenne la lumière sur quelques centièmes de seconde : une LED alimentée
    // en 50 Hz paraît fixe (une alternance sur deux), en 1 Hz elle clignote.
    const instant = this.detruit ? 0 : Math.max(0, Math.min(2, i / this.num('inom')));
    const k = r.regimeVariable ? Math.min(1, dt / 0.04) : 1;
    this.luminosite += (instant - this.luminosite) * k;
    if (this.detruit) this.luminosite = 0;
    this.inverse = !r.regimeVariable && !this.detruit && this.tension < -0.5;
    if (this.inverse) r.alerte('info', `${this.nom} est montée à l'envers (polarisée en inverse) : elle reste éteinte.`, this);
    if (this.detruit) return;
    if (i > 3 * ifmax) this.echauffement = 1;
    else this.chauffer(i / ifmax, dt, 2);
    if (this.surcharge && this.echauffement < 1) {
      r.alerte(
        'avertissement',
        `${this.nom} en surintensité : I_F = ${f(r.regimeVariable ? this.courantEff : i, 'A')}` +
          `${r.regimeVariable ? ' eff' : ''}, I_F max = ${f(ifmax, 'A')}.`,
        this,
      );
    }
    if (this.echauffement >= 1) {
      this.detruit = true;
      this.surcharge = false;
      this.luminosite = 0;
      r.evenement(
        'danger',
        `${this.nom} a grillé : surintensité I_F = ${f(i, 'A')} > I_F max = ${f(ifmax, 'A')}. ` +
          `Ajoutez une résistance de limitation en série.`,
        this,
      );
    }
  }
  reparer(): void {
    super.reparer();
    this.vdPrec = 0;
  }
  ecrire(cle: string, valeur: ValeurParam): void {
    this.params[cle] = valeur;
    if (cle === 'couleur' && COULEURS_LED[String(valeur)]) this.params.vf = COULEURS_LED[String(valeur)].vf;
  }
  couleurCss(): string {
    return COULEURS_LED[String(this.params.couleur)]?.css ?? '#ff2a2a';
  }
  proprietes(): Propriete[] {
    return [
      {
        cle: 'couleur',
        libelle: 'Couleur',
        type: 'choix',
        choix: Object.entries(COULEURS_LED).map(([valeur, c]) => ({ valeur, libelle: c.libelle })),
      },
      { cle: 'vf', libelle: 'Seuil de conduction V_F', type: 'nombre', unite: 'V', min: 0.5, max: 5 },
      { cle: 'inom', libelle: 'Courant nominal I_F', type: 'nombre', unite: 'A', min: 0.001, max: 1 },
      { cle: 'ifmax', libelle: 'Courant max (constructeur)', type: 'nombre', unite: 'A', min: 0.001, max: 2 },
    ];
  }
}

/* ------------------------------------------------------------------ */
/* Interrupteur et bouton poussoir                                     */
/* ------------------------------------------------------------------ */
const R_CONTACT = 1e-3;

export class Interrupteur extends Composant {
  readonly type: TypeComposant = 'interrupteur';
  readonly prefixe: string = 'K';
  readonly libelleType: string = 'Interrupteur';

  constructor(ferme = false) {
    super();
    this.params = { ferme };
  }
  bornes(): DefBorne[] {
    return [
      { nom: '1', x: -40, y: 0 },
      { nom: '2', x: 40, y: 0 },
    ];
  }
  estFerme(): boolean {
    return this.params.ferme === true;
  }
  basculer(): void {
    this.params.ferme = !this.estFerme();
  }
  stamp(sys: SystemeMNA, n: number[]): void {
    if (this.estFerme()) sys.conductance(n[0], n[1], 1 / R_CONTACT);
  }
  courantsBornes(a: Acces): number[] {
    const i = this.estFerme() ? (a.v(0) - a.v(1)) / R_CONTACT : 0;
    return [i, -i];
  }
  proprietes(): Propriete[] {
    return [{ cle: 'ferme', libelle: 'Fermé', type: 'case' }];
  }
}

export class Poussoir extends Interrupteur {
  readonly type: TypeComposant = 'poussoir';
  readonly prefixe: string = 'BP';
  readonly libelleType: string = 'Bouton poussoir';
  /** État momentané : vrai tant que l'on maintient le clic. */
  appuye = false;

  constructor() {
    super(false);
    this.params = {};
  }
  estFerme(): boolean {
    return this.appuye;
  }
  proprietes(): Propriete[] {
    return [];
  }
}

/* ------------------------------------------------------------------ */
/* Multimètre (numérique ou analogique)                                */
/* ------------------------------------------------------------------ */
export type ModeMultimetre = 'off' | 'V' | 'Vac' | 'A' | 'Aac' | 'ohm';
export const MODES_MULTIMETRE: { mode: ModeMultimetre; libelle: string }[] = [
  { mode: 'off', libelle: 'OFF' },
  { mode: 'V', libelle: 'V⎓' },
  { mode: 'Vac', libelle: 'V∿' },
  { mode: 'A', libelle: 'A⎓' },
  { mode: 'Aac', libelle: 'A∿' },
  { mode: 'ohm', libelle: 'Ω' },
];

const R_VOLTMETRE = 10e6; // impédance d'entrée 10 MΩ
const R_AMPEREMETRE = 0.01; // shunt 10 mΩ
const I_OHMMETRE = 1e-3; // courant de mesure 1 mA
const I_FUSIBLE = 10; // calibre 10 A
/** Constante de temps de l'affichage des appareils en régime variable (s). */
const TAU_MESURE = 0.3;

/** Coefficient de la moyenne glissante exponentielle (1 = pas de lissage, en continu). */
function lissage(r: Rapport, dt: number): number {
  return r.regimeVariable ? Math.min(1, dt / TAU_MESURE) : 1;
}

export class Multimetre extends Composant {
  readonly type = 'multimetre';
  readonly prefixe = 'M';
  readonly libelleType = 'Multimètre';
  readonly pivotable = false;
  /** Valeur affichée dans l'unité du mode (V, A ou Ω) ; NaN = hors calibre. */
  lecture = 0;
  // Moyennes glissantes de la grandeur mesurée et de son carré
  private moy = 0;
  private moy2 = 0;
  private dernierMode: ModeMultimetre | null = null;

  constructor(variante: 'numerique' | 'analogique' = 'numerique', mode: ModeMultimetre = 'V') {
    super();
    this.params = { variante, mode };
  }
  get mode(): ModeMultimetre {
    return this.params.mode as ModeMultimetre;
  }
  get analogique(): boolean {
    return this.params.variante === 'analogique';
  }
  private get modeTension(): boolean {
    return this.mode === 'V' || this.mode === 'Vac';
  }
  private get modeCourant(): boolean {
    return this.mode === 'A' || this.mode === 'Aac';
  }
  /** Mesure en alternatif : valeur efficace de la seule composante alternative (« AC »). */
  get modeAlternatif(): boolean {
    return this.mode === 'Vac' || this.mode === 'Aac';
  }
  bornes(): DefBorne[] {
    return [
      // Indices fixes (0 = COM, 1 = VΩA) : seules les positions ont été inversées le 2026-11-18,
      // VΩA (rouge) à gauche et COM (noire) à droite.
      { nom: 'COM', x: 40, y: 100, polarite: 'moins' },
      { nom: 'VΩA', x: -40, y: 100, polarite: 'plus' },
    ];
  }
  nbBranches(): number {
    return this.modeCourant && !this.detruit ? 1 : 0;
  }
  stamp(sys: SystemeMNA, n: number[], br: number[]): void {
    const [com, vin] = n;
    if (this.modeTension) sys.conductance(vin, com, 1 / R_VOLTMETRE);
    else if (this.modeCourant) {
      if (!this.detruit) sys.sourceTension(vin, com, br[0], 0, R_AMPEREMETRE);
    } else if (this.mode === 'ohm') {
      // L'appareil fait sortir 1 mA par VΩA et le récupère par COM
      sys.sourceCourant(com, vin, I_OHMMETRE);
      sys.conductance(vin, com, 1e-9);
    }
  }
  courantsBornes(a: Acces): number[] {
    let i = 0; // courant entrant par VΩA
    if (this.modeTension) i = (a.v(1) - a.v(0)) / R_VOLTMETRE;
    else if (this.modeCourant) i = this.detruit ? 0 : a.ib(0);
    else if (this.mode === 'ohm') i = -I_OHMMETRE + (a.v(1) - a.v(0)) * 1e-9;
    return [-i, i];
  }
  mettreAJour(a: Acces, dt: number, r: Rapport): void {
    const u = a.v(1) - a.v(0);
    this.tension = u;
    this.puissance = 0;
    if (this.mode !== this.dernierMode) {
      this.dernierMode = this.mode;
      this.moy = 0;
      this.moy2 = 0;
    }
    let x = 0; // grandeur instantanée
    if (this.modeTension) x = u;
    else if (this.modeCourant) {
      x = this.detruit ? 0 : a.ib(0);
      if (!this.detruit && Math.abs(x) > I_FUSIBLE) {
        this.detruit = true;
        r.evenement(
          'danger',
          `Fusible de ${this.nom} fondu : I = ${f(Math.abs(x), 'A')} > ${I_FUSIBLE} A. ` +
            `Un ampèremètre se branche en série, jamais en parallèle !`,
          this,
        );
        x = 0;
      }
    } else if (this.mode === 'ohm') {
      const rMes = u / I_OHMMETRE;
      this.lecture = rMes > 20e6 || rMes < -1 ? NaN : Math.max(0, rMes);
      this.courant = 0;
      return;
    }
    // Position « continu » : valeur moyenne ; position « alternatif » : valeur efficace
    // de la composante alternative, √(<x²> − <x>²), comme un multimètre « TRMS AC ».
    const k = lissage(r, dt);
    this.moy += (x - this.moy) * k;
    this.moy2 += (x * x - this.moy2) * k;
    this.lecture = this.modeAlternatif ? Math.sqrt(Math.max(0, this.moy2 - this.moy * this.moy)) : this.moy;
    if (this.modeAlternatif && this.lecture < 1e-9) this.lecture = 0;
    this.courant = this.modeCourant ? x : 0;
  }
  /** Texte de l'afficheur (style multimètre numérique). */
  affichage(): string {
    const ac = this.modeAlternatif ? '~' : '';
    switch (this.mode) {
      case 'off':
        return '';
      case 'A':
      case 'Aac':
        return this.detruit ? 'FUSE' : f(this.lecture, 'A', 4) + ac;
      case 'ohm':
        return Number.isNaN(this.lecture) ? 'OL' : f(this.lecture, 'Ω', 4);
      default:
        return f(this.lecture, 'V', 4) + ac;
    }
  }
  proprietes(): Propriete[] {
    return [
      {
        cle: 'mode',
        libelle: 'Fonction',
        type: 'choix',
        choix: [
          { valeur: 'off', libelle: 'Arrêt' },
          { valeur: 'V', libelle: 'Voltmètre continu (V⎓)' },
          { valeur: 'Vac', libelle: 'Voltmètre alternatif (V∿, efficace)' },
          { valeur: 'A', libelle: 'Ampèremètre continu (A⎓)' },
          { valeur: 'Aac', libelle: 'Ampèremètre alternatif (A∿, efficace)' },
          { valeur: 'ohm', libelle: 'Ohmmètre (Ω)' },
        ],
      },
      {
        cle: 'variante',
        libelle: 'Affichage',
        type: 'choix',
        choix: [
          { valeur: 'numerique', libelle: 'Numérique' },
          { valeur: 'analogique', libelle: 'Analogique (aiguille)' },
        ],
      },
    ];
  }
}

/* ------------------------------------------------------------------ */
/* Wattmètre : circuit courant (série) + circuit tension (parallèle)   */
/* ------------------------------------------------------------------ */
export class Wattmetre extends Composant {
  readonly type = 'wattmetre';
  readonly prefixe = 'W';
  readonly libelleType = 'Wattmètre';
  readonly pivotable = false;
  /** Valeurs affichées : en alternatif P moyenne, U et I efficaces. */
  pAffichee = 0;
  uAffichee = 0;
  iAffichee = 0;
  alternatif = false;
  private pm = 0;
  private um2 = 0;
  private im2 = 0;

  bornes(): DefBorne[] {
    return [
      { nom: 'I entrée', x: -60, y: 60, polarite: 'plus' },
      { nom: 'I sortie', x: -20, y: 60, polarite: 'moins' },
      { nom: 'U +', x: 20, y: 60, polarite: 'plus' },
      { nom: 'U −', x: 60, y: 60, polarite: 'moins' },
    ];
  }
  nbBranches(): number {
    return 1;
  }
  stamp(sys: SystemeMNA, n: number[], br: number[]): void {
    sys.sourceTension(n[0], n[1], br[0], 0, R_AMPEREMETRE);
    sys.conductance(n[2], n[3], 1 / R_VOLTMETRE);
  }
  courantsBornes(a: Acces): number[] {
    const i = a.ib(0);
    const iu = (a.v(2) - a.v(3)) / R_VOLTMETRE;
    return [i, -i, iu, -iu];
  }
  mettreAJour(a: Acces, dt: number, r: Rapport): void {
    const u = a.v(2) - a.v(3);
    const i = a.ib(0);
    this.tension = u;
    this.courant = i;
    this.puissance = u * i;
    const k = lissage(r, dt);
    this.pm += (u * i - this.pm) * k;
    this.um2 += (u * u - this.um2) * k;
    this.im2 += (i * i - this.im2) * k;
    this.alternatif = r.regimeVariable;
    this.pAffichee = this.pm;
    this.uAffichee = this.alternatif ? Math.sqrt(this.um2) : u;
    this.iAffichee = this.alternatif ? Math.sqrt(this.im2) : i;
  }
}

/* ------------------------------------------------------------------ */
/* Oscilloscope : une voie (CH1) et une base de temps                  */
/* ------------------------------------------------------------------ */
/** Calibres de la voie (V/div) et de la base de temps (s/div), comme sur un appareil réel. */
export const CALIBRES_VOLTS = [0.01, 0.02, 0.05, 0.1, 0.2, 0.5, 1, 2, 5, 10, 20];
export const CALIBRES_TEMPS = [1e-4, 2e-4, 5e-4, 1e-3, 2e-3, 5e-3, 1e-2, 2e-2, 5e-2, 0.1, 0.2, 0.5, 1];
/** Écran de 10 divisions horizontales sur 8 verticales. */
export const DIV_X = 10;
export const DIV_Y = 8;
const R_OSCILLOSCOPE = 1e6; // impédance d'entrée 1 MΩ
const POINTS_TRACE = 301;
const PERIODE_RAFRAICHISSEMENT = 0.1; // s

export interface MesuresOscilloscope {
  /** Période (s) ; NaN si moins de deux fronts montants à l'écran. */
  periode: number;
  frequence: number;
  max: number;
  min: number;
  /** Tension crête à crête. */
  crete: number;
  moyenne: number;
  efficace: number;
}

export class Oscilloscope extends Composant {
  readonly type = 'oscilloscope';
  readonly prefixe = 'O';
  readonly libelleType = 'Oscilloscope';
  readonly pivotable = false;
  /** Tension CH1 − masse échantillonnée sur la largeur de l'écran. */
  trace = new Float64Array(POINTS_TRACE).fill(NaN);
  mesures: MesuresOscilloscope | null = null;
  private attente = 0;

  constructor() {
    super();
    this.params = { voltsDiv: 2, tempsDiv: 0.005, positionY: 0, t1: 1, t2: 5, auto: true };
  }
  bornes(): DefBorne[] {
    return [
      { nom: 'CH1', x: 160, y: -160, polarite: 'plus' },
      { nom: 'Masse', x: 220, y: -160, polarite: 'moins' },
    ];
  }
  stamp(sys: SystemeMNA, n: number[]): void {
    sys.conductance(n[0], n[1], 1 / R_OSCILLOSCOPE);
  }
  courantsBornes(a: Acces): number[] {
    const i = (a.v(0) - a.v(1)) / R_OSCILLOSCOPE;
    return [i, -i];
  }
  mettreAJour(a: Acces): void {
    this.tension = a.v(0) - a.v(1);
    this.courant = 0;
    this.puissance = 0;
  }
  ecrire(cle: string, valeur: ValeurParam): void {
    this.params[cle] = cle === 'voltsDiv' || cle === 'tempsDiv' ? Number(valeur) : valeur;
    this.attente = 0; // nouvelle acquisition immédiate
  }
  /** Durée représentée par la largeur de l'écran (s). */
  dureeEcran(): number {
    return this.num('tempsDiv') * DIV_X;
  }
  /** Rafraîchit la trace une dizaine de fois par seconde. */
  doitRafraichir(dt: number): boolean {
    this.attente -= dt;
    if (this.attente > 0) return false;
    this.attente = PERIODE_RAFRAICHISSEMENT;
    return true;
  }
  /** Tourne un bouton d'un cran (sens = +1 ou −1). */
  cran(cle: 'voltsDiv' | 'tempsDiv', sens: number): void {
    const liste = cle === 'voltsDiv' ? CALIBRES_VOLTS : CALIBRES_TEMPS;
    const i = liste.findIndex((v) => Math.abs(v - this.num(cle)) < v * 1e-6);
    const j = Math.max(0, Math.min(liste.length - 1, (i < 0 ? 0 : i) + sens));
    this.ecrire(cle, liste[j]);
  }
  /** Écart entre les curseurs T1 et T2 (s). */
  ecartCurseurs(): number {
    return Math.abs(this.num('t2') - this.num('t1')) * this.num('tempsDiv');
  }

  /**
   * Mesures automatiques sur la trace : les fronts montants sont repérés au
   * passage du niveau milieu (avec hystérésis) ; la période est l'écart moyen
   * entre fronts, la valeur efficace est calculée sur un nombre entier de périodes.
   */
  analyser(): void {
    const t = this.trace;
    const n = t.length;
    let max = -Infinity;
    let min = Infinity;
    for (const v of t) {
      if (Number.isNaN(v)) continue;
      max = Math.max(max, v);
      min = Math.min(min, v);
    }
    if (!Number.isFinite(max)) {
      this.mesures = null;
      return;
    }
    const niveau = (max + min) / 2;
    const hysteresis = 0.1 * (max - min);
    const fronts: number[] = []; // positions (en échantillons, interpolées)
    if (max - min > 1e-6) {
      // Armé d'emblée si la trace commence sous le niveau (front de déclenchement en début d'écran)
      let arme = t[0] < niveau;
      for (let i = 1; i < n; i++) {
        if (t[i] < niveau - hysteresis) arme = true;
        if (arme && t[i - 1] < niveau && t[i] >= niveau) {
          fronts.push(i - 1 + (niveau - t[i - 1]) / (t[i] - t[i - 1]));
          arme = false;
        }
      }
    }
    const pas = this.dureeEcran() / (n - 1);
    let periode = NaN;
    let debut = 0;
    let fin = n - 1;
    if (fronts.length >= 2) {
      periode = ((fronts[fronts.length - 1] - fronts[0]) / (fronts.length - 1)) * pas;
      debut = Math.ceil(fronts[0]);
      fin = Math.floor(fronts[fronts.length - 1]);
    }
    let somme = 0;
    let somme2 = 0;
    let compte = 0;
    for (let i = debut; i <= fin; i++) {
      if (Number.isNaN(t[i])) continue;
      somme += t[i];
      somme2 += t[i] * t[i];
      compte++;
    }
    this.mesures = {
      periode,
      frequence: 1 / periode,
      max,
      min,
      crete: max - min,
      moyenne: compte ? somme / compte : 0,
      efficace: compte ? Math.sqrt(somme2 / compte) : 0,
    };
  }

  proprietes(): Propriete[] {
    return [
      {
        cle: 'voltsDiv',
        libelle: 'Sensibilité CH1 (VOLTS/DIV)',
        type: 'choix',
        choix: CALIBRES_VOLTS.map((v) => ({ valeur: String(v), libelle: `${f(v, 'V', 3, true)} / div` })),
      },
      {
        cle: 'tempsDiv',
        libelle: 'Base de temps (TIME/DIV)',
        type: 'choix',
        choix: CALIBRES_TEMPS.map((v) => ({ valeur: String(v), libelle: `${f(v, 's', 3, true)} / div` })),
      },
      {
        cle: 'positionY',
        libelle: 'Position verticale Y-POS',
        type: 'nombre',
        unite: 'div',
        min: -4,
        max: 4,
        curseur: { min: -4, max: 4, pas: 0.2 },
      },
      {
        cle: 't1',
        libelle: 'Curseur T1',
        type: 'nombre',
        unite: 'div',
        min: 0,
        max: DIV_X,
        curseur: { min: 0, max: DIV_X, pas: 0.05 },
        aide: 'Astuce : faites glisser T1 et T2 directement sur l’écran.',
      },
      { cle: 't2', libelle: 'Curseur T2', type: 'nombre', unite: 'div', min: 0, max: DIV_X, curseur: { min: 0, max: DIV_X, pas: 0.05 } },
      { cle: 'auto', libelle: 'Mesures automatiques (T, f, Umax, Ucc)', type: 'case' },
    ];
  }
}

/* ------------------------------------------------------------------ */
/* Fabrique                                                            */
/* ------------------------------------------------------------------ */
export function creerComposant(type: TypeComposant): Composant {
  switch (type) {
    case 'pile':
      return new Pile();
    case 'generateur':
      return new GenerateurAlternatif();
    case 'resistance':
      return new Resistance();
    case 'led':
      return new Led();
    case 'interrupteur':
      return new Interrupteur();
    case 'poussoir':
      return new Poussoir();
    case 'multimetre':
      return new Multimetre();
    case 'wattmetre':
      return new Wattmetre();
    case 'oscilloscope':
      return new Oscilloscope();
    default:
      throw new Error(`Type de composant inconnu : ${String(type)}`);
  }
}

export function chargerComposant(d: DonneesComposant): Composant {
  const c = creerComposant(d.type);
  c.id = d.id;
  c.nom = d.nom;
  c.x = d.x;
  c.y = d.y;
  c.rotation = d.rotation ?? 0;
  c.miroir = d.miroir ?? false;
  c.params = { ...c.params, ...d.params };
  c.detruit = d.detruit ?? false;
  return c;
}
