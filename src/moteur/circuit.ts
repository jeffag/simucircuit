/**
 * Circuit : composants + fils, construction des équipotentielles (nœuds),
 * résolution MNA avec Newton-Raphson pour les éléments non linéaires (LED),
 * détection des courts-circuits et calcul du courant dans chaque fil.
 */
import { SystemeMNA } from './systeme';
import {
  Acces,
  Composant,
  DonneesComposant,
  GenerateurAlternatif,
  NiveauAlerte,
  Oscilloscope,
  Pile,
  Rapport,
  chargerComposant,
  nouvelId,
} from './composants';

export interface ExtremiteFil {
  composant: string;
  borne: number;
}

export interface Point {
  x: number;
  y: number;
}

export interface Fil {
  id: string;
  a: ExtremiteFil;
  b: ExtremiteFil;
  couleur: string;
  /** Points de passage intermédiaires (coudes). */
  points: Point[];
  /** Courant conventionnel de a vers b (A), calculé à chaque pas. */
  courant: number;
}

export interface Alerte {
  niveau: NiveauAlerte;
  message: string;
  composantId?: string;
  temps?: number;
}

export interface DonneesCircuit {
  composants: DonneesComposant[];
  fils: Omit<Fil, 'courant'>[];
}

/** Topologie du circuit prête à être résolue à un instant quelconque. */
interface Modele {
  sys: SystemeMNA;
  noeuds: number[][];
  branches: number[][];
  nbNoeuds: number;
  total: number;
  decalage: number[];
  indexBorne: (e: ExtremiteFil) => number;
  acces: (x: Float64Array, k: number) => Acces;
}

/** Union-Find : regroupe les bornes reliées par des fils en équipotentielles. */
class Ensembles {
  private parent: Int32Array;
  constructor(n: number) {
    this.parent = new Int32Array(n);
    for (let i = 0; i < n; i++) this.parent[i] = i;
  }
  racine(i: number): number {
    while (this.parent[i] !== i) {
      this.parent[i] = this.parent[this.parent[i]];
      i = this.parent[i];
    }
    return i;
  }
  unir(a: number, b: number): void {
    const ra = this.racine(a);
    const rb = this.racine(b);
    if (ra !== rb) this.parent[ra] = rb;
  }
}

const GMIN = 1e-12; // petite conductance vers la masse : évite les nœuds flottants
const ITERATIONS_MAX = 200;
/** Nombre minimal de calculs par période d'une source alternative. */
const POINTS_PAR_PERIODE = 24;
/** Plafond de calculs par image (garde l'animation fluide aux fréquences élevées). */
const SOUS_PAS_MAX = 96;
/** Constante de temps des valeurs efficaces et moyennes (s). */
const TAU_MOYENNE = 0.3;

export class Circuit {
  composants: Composant[] = [];
  fils: Fil[] = [];
  /** En dessous de cette résistance vue par une source, on signale un court-circuit (Ω). */
  seuilCourtCircuit = 1;
  /** Alertes d'état du dernier pas. */
  alertes: Alerte[] = [];
  /** Événements marquants (destructions, courts-circuits), du plus ancien au plus récent. */
  journal: Alerte[] = [];
  /** Nombre total d'événements depuis la création (pour les notifications). */
  compteurEvenements = 0;
  erreur: string | null = null;
  iterations = 0;
  /** Vrai si une source alternative est présente : les mesures sont moyennées. */
  regimeVariable = false;
  /** Nombre de calculs effectués à la dernière image. */
  sousPas = 1;
  temps = 0;

  /* --------------------------- édition --------------------------- */

  ajouter<T extends Composant>(c: T, x?: number, y?: number): T {
    if (x !== undefined) c.x = x;
    if (y !== undefined) c.y = y;
    if (!c.nom) c.nom = this.nomLibre(c.prefixe);
    this.composants.push(c);
    return c;
  }

  nomLibre(prefixe: string): string {
    const pris = new Set(this.composants.map((c) => c.nom));
    let k = 1;
    while (pris.has(`${prefixe}${k}`)) k++;
    return `${prefixe}${k}`;
  }

  trouver(id: string): Composant | undefined {
    return this.composants.find((c) => c.id === id);
  }

  supprimerComposant(id: string): void {
    this.composants = this.composants.filter((c) => c.id !== id);
    this.fils = this.fils.filter((f) => f.a.composant !== id && f.b.composant !== id);
  }

  supprimerFil(id: string): void {
    this.fils = this.fils.filter((f) => f.id !== id);
  }

  /** Relie deux bornes (désignées par leur indice ou leur nom). */
  relier(ca: Composant, ba: number | string, cb: Composant, bb: number | string, couleur = '#1f6fd1', points: Point[] = []): Fil {
    const idx = (c: Composant, b: number | string) => {
      if (typeof b === 'number') return b;
      const i = c.bornes().findIndex((x) => x.nom === b);
      if (i < 0) throw new Error(`Borne « ${b} » inconnue sur ${c.nom}`);
      return i;
    };
    const fil: Fil = {
      id: nouvelId('f'),
      a: { composant: ca.id, borne: idx(ca, ba) },
      b: { composant: cb.id, borne: idx(cb, bb) },
      couleur,
      points,
      courant: 0,
    };
    this.fils.push(fil);
    return fil;
  }

  /* -------------------------- simulation ------------------------- */

  /**
   * Avance la simulation de dt (s), typiquement une image (1/60 s).
   * En continu, un seul calcul suffit. En présence d'un générateur alternatif,
   * l'intervalle est découpé en sous-pas (au moins 24 points par période) :
   * chaque sous-pas est un calcul « quasi statique » à l'instant t, ce qui est
   * exact pour un circuit sans condensateur ni bobine.
   */
  pas(dt: number): void {
    const generateurs = this.composants.filter((c): c is GenerateurAlternatif => c instanceof GenerateurAlternatif);
    this.regimeVariable = generateurs.length > 0;
    const fmax = Math.max(0, ...generateurs.map((g) => g.num('frequence')));
    const n = this.regimeVariable ? Math.min(SOUS_PAS_MAX, Math.max(1, Math.ceil(dt * fmax * POINTS_PAR_PERIODE))) : 1;
    this.sousPas = n;
    // Alertes cumulées sur l'image : une par composant et par niveau (la dernière)
    const alertes = new Map<string, Alerte>();
    for (let k = 0; k < n; k++) if (!this.pasElementaire(dt / n, alertes)) break;
    this.alertes = [...alertes.values()];
    this.acquerirOscilloscopes(dt);
  }

  /** Un calcul complet à l'instant t + dt. Retourne false si le système est insoluble. */
  private pasElementaire(dt: number, alertes: Map<string, Alerte>): boolean {
    this.temps += dt;
    const comps = this.composants;
    const m = this.construireModele();
    const x = this.resoudreModele(m, this.temps);
    if (!x) {
      this.erreur = 'Erreur de simulation : système insoluble, vérifiez les connexions du circuit.';
      alertes.set('erreur', { niveau: 'danger', message: this.erreur });
      return false;
    }

    // 6. Mise à jour des composants et collecte des alertes
    const rapport: Rapport = {
      seuilCourtCircuit: this.seuilCourtCircuit,
      regimeVariable: this.regimeVariable,
      alerte: (niveau, message, c) => alertes.set(`${c.id}|${niveau}`, { niveau, message, composantId: c.id }),
      evenement: (niveau, message, c) => {
        this.journal.push({ niveau, message, composantId: c.id, temps: this.temps });
        if (this.journal.length > 50) this.journal.shift();
        this.compteurEvenements++;
      },
    };
    comps.forEach((c, k) => c.mettreAJour(m.acces(x, k), dt, rapport));
    if (this.erreur) alertes.set('erreur', { niveau: 'avertissement', message: this.erreur });

    // Valeurs efficaces et puissance moyenne (moyenne glissante exponentielle)
    const k = this.regimeVariable ? Math.min(1, dt / TAU_MOYENNE) : 1;
    for (const c of comps) {
      c.u2 += (c.tension * c.tension - c.u2) * k;
      c.i2 += (c.courant * c.courant - c.i2) * k;
      c.puissanceMoy += (c.puissance - c.puissanceMoy) * k;
      c.tensionEff = Math.sqrt(c.u2);
      c.courantEff = Math.sqrt(c.i2);
    }

    // 7. Courant dans chaque fil (pour l'animation et le repérage du court-circuit)
    const injection = new Float64Array(m.total);
    comps.forEach((c, k) => {
      c.courantsBornes(m.acces(x, k)).forEach((i, b) => (injection[m.decalage[k] + b] = i));
    });
    this.calculerCourantsFils(m.indexBorne, injection, m.total);
    return true;
  }

  /**
   * Construit la topologie : bornes, équipotentielles (fils), masse, nœuds
   * internes et branches. Ne dépend pas de l'instant de calcul.
   */
  private construireModele(): Modele {
    const comps = this.composants;
    // 1. Indexation de toutes les bornes
    const decalage: number[] = [];
    let total = 0;
    const indexComp = new Map<string, number>();
    comps.forEach((c, k) => {
      decalage.push(total);
      indexComp.set(c.id, k);
      total += c.bornes().length;
    });
    const indexBorne = (e: ExtremiteFil): number => {
      const k = indexComp.get(e.composant);
      if (k === undefined || e.borne >= comps[k].bornes().length) return -1;
      return decalage[k] + e.borne;
    };

    // 2. Équipotentielles : les fils sont des conducteurs parfaits
    const ens = new Ensembles(total);
    for (const fil of this.fils) {
      const a = indexBorne(fil.a);
      const b = indexBorne(fil.b);
      if (a >= 0 && b >= 0) ens.unir(a, b);
    }

    // 3. Choix de la masse : borne − de la première pile (sinon le premier nœud)
    const premierePile = comps.findIndex((c) => c instanceof Pile);
    const racineMasse = total === 0 ? -1 : ens.racine(premierePile >= 0 ? decalage[premierePile] + 1 : 0);
    const noeudDeRacine = new Map<number, number>();
    let nbNoeuds = 0;
    const noeudBorne = new Int32Array(total);
    for (let i = 0; i < total; i++) {
      const r = ens.racine(i);
      if (r === racineMasse) {
        noeudBorne[i] = -1;
        continue;
      }
      let n = noeudDeRacine.get(r);
      if (n === undefined) {
        n = nbNoeuds++;
        noeudDeRacine.set(r, n);
      }
      noeudBorne[i] = n;
    }

    // 4. Nœuds internes et branches
    let nbBranches = 0;
    const noeuds: number[][] = [];
    const branches: number[][] = [];
    comps.forEach((c, k) => {
      const nb = c.bornes().length;
      const n: number[] = [];
      for (let i = 0; i < nb; i++) n.push(noeudBorne[decalage[k] + i]);
      for (let i = 0; i < c.nbNoeudsInternes(); i++) n.push(nbNoeuds++);
      const br: number[] = [];
      for (let i = 0; i < c.nbBranches(); i++) br.push(nbBranches++);
      noeuds.push(n);
      branches.push(br);
    });

    const acces = (x: Float64Array, k: number): Acces => ({
      v: (i: number) => {
        const n = noeuds[k][i];
        return n < 0 ? 0 : x[n];
      },
      ib: (j: number) => x[nbNoeuds + branches[k][j]],
    });
    return { sys: new SystemeMNA(nbNoeuds, nbBranches), noeuds, branches, nbNoeuds, total, decalage, indexBorne, acces };
  }

  /** 5. Newton-Raphson à l'instant t (une seule itération si tout est linéaire). */
  private resoudreModele(m: Modele, t: number): Float64Array | null {
    const comps = this.composants;
    comps.forEach((c) => c.fixerTemps(t));
    const nonLineaire = comps.some((c) => c.nonLineaire());
    let x: Float64Array | null = null;
    let prec: Float64Array | null = null;
    this.erreur = null;
    let it = 0;
    for (; it < ITERATIONS_MAX; it++) {
      m.sys.reinitialiser();
      comps.forEach((c, k) => c.stamp(m.sys, m.noeuds[k], m.branches[k], prec ? m.acces(prec, k) : null));
      for (let n = 0; n < m.nbNoeuds; n++) m.sys.conductance(n, -1, GMIN);
      x = m.sys.resoudre();
      if (!x) break;
      if (!nonLineaire) break;
      if (prec && converge(x, prec) && !comps.some((c) => c.limite)) break;
      prec = x;
    }
    this.iterations = it + 1;
    if (x && it >= ITERATIONS_MAX) this.erreur = 'La simulation peine à converger : résultats approximatifs.';
    return x;
  }

  /**
   * Acquisition des oscilloscopes, par échantillonnage en temps équivalent :
   * le circuit étant sans mémoire (pas de condensateur ni de bobine), on peut le
   * résoudre directement à chacun des instants de l'écran, quelle que soit la
   * base de temps. Le départ de la trace est synchronisé sur le début de période
   * (front montant) du premier générateur, un échantillon avant le front
   * (pré-déclenchement), ce qui donne une image stable.
   */
  private acquerirOscilloscopes(dt: number): void {
    const scopes = this.composants.filter((c): c is Oscilloscope => c instanceof Oscilloscope);
    const aRafraichir = scopes.filter((s) => s.doitRafraichir(dt));
    if (aRafraichir.length === 0) return;
    const m = this.construireModele();
    const generateur = this.composants.find((c): c is GenerateurAlternatif => c instanceof GenerateurAlternatif);
    const f = generateur ? generateur.num('frequence') : 0;
    // Déclenchement : prochain début de période du générateur
    const t0 = f > 0 ? Math.ceil(this.temps * f) / f : this.temps;
    const erreur = this.erreur;
    for (const s of aRafraichir) {
      const k = this.composants.indexOf(s);
      const duree = s.dureeEcran();
      const n = s.trace.length;
      // Pré-déclenchement d'un échantillon : le front montant (signal carré) reste visible
      const pas = duree / (n - 1);
      for (let i = 0; i < n; i++) {
        const x = this.resoudreModele(m, t0 + pas * (i - 1));
        const a = x ? m.acces(x, k) : null;
        s.trace[i] = a ? a.v(0) - a.v(1) : NaN;
      }
      s.analyser();
    }
    // Remet les sources à l'instant courant
    this.composants.forEach((c) => c.fixerTemps(this.temps));
    this.erreur = erreur;
  }

  /**
   * Dans chaque équipotentielle, les fils forment un graphe. On en extrait un
   * arbre couvrant et on y applique la loi des nœuds depuis les feuilles :
   * le courant d'un fil est la somme des courants absorbés par le sous-arbre.
   * (Les fils redondants formant une boucle sont parcourus à courant nul.)
   */
  private calculerCourantsFils(indexBorne: (e: ExtremiteFil) => number, injection: Float64Array, total: number): void {
    const adjacence: { fil: Fil; autre: number; depuisA: boolean }[][] = Array.from({ length: total }, () => []);
    for (const fil of this.fils) {
      fil.courant = 0;
      const a = indexBorne(fil.a);
      const b = indexBorne(fil.b);
      if (a < 0 || b < 0 || a === b) continue;
      adjacence[a].push({ fil, autre: b, depuisA: true });
      adjacence[b].push({ fil, autre: a, depuisA: false });
    }
    const vu = new Uint8Array(total);
    const flux = Float64Array.from(injection);
    for (let depart = 0; depart < total; depart++) {
      if (vu[depart] || adjacence[depart].length === 0) continue;
      const ordre: number[] = [depart];
      const parent = new Map<number, { noeud: number; fil: Fil; depuisA: boolean }>();
      vu[depart] = 1;
      for (let q = 0; q < ordre.length; q++) {
        const u = ordre[q];
        for (const { fil, autre, depuisA } of adjacence[u]) {
          if (vu[autre]) continue;
          vu[autre] = 1;
          parent.set(autre, { noeud: u, fil, depuisA });
          ordre.push(autre);
        }
      }
      for (let q = ordre.length - 1; q > 0; q--) {
        const v = ordre[q];
        const p = parent.get(v)!;
        // Le courant va du parent vers v ; signe selon le sens a→b du fil
        p.fil.courant = p.depuisA ? flux[v] : -flux[v];
        flux[p.noeud] += flux[v];
      }
    }
  }

  /* ------------------------ sérialisation ------------------------ */

  serialiser(): DonneesCircuit {
    return {
      composants: this.composants.map((c) => c.serialiser()),
      fils: this.fils.map(({ id, a, b, couleur, points }) => ({
        id,
        a: { ...a },
        b: { ...b },
        couleur,
        points: points.map((p) => ({ ...p })),
      })),
    };
  }

  static charger(d: DonneesCircuit): Circuit {
    const c = new Circuit();
    c.composants = (d.composants ?? []).map(chargerComposant);
    const ids = new Set(c.composants.map((k) => k.id));
    c.fils = (d.fils ?? [])
      .filter((f) => ids.has(f.a.composant) && ids.has(f.b.composant))
      .map((f) => ({ ...f, points: f.points ?? [], courant: 0 }));
    return c;
  }
}

function converge(x: Float64Array, prec: Float64Array): boolean {
  for (let i = 0; i < x.length; i++) {
    if (Math.abs(x[i] - prec[i]) > 1e-7 + 1e-6 * Math.abs(x[i])) return false;
  }
  return true;
}
