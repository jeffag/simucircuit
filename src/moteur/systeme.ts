import { resoudreLineaire } from './algebre';

/**
 * Système d'équations de l'analyse nodale modifiée (MNA).
 *
 * Inconnues : tensions des nœuds (la masse, d'indice -1, est exclue)
 * puis courants des branches « source de tension ».
 *
 *   [ G  B ] [ v ]   [ i ]
 *   [ C  D ] [ j ] = [ e ]
 *
 * - G : conductances (loi d'Ohm), lignes = loi des nœuds de Kirchhoff ;
 * - B, C : incidence des sources de tension ;
 * - D : résistance interne des sources (−r sur la diagonale) ;
 * - i : courants injectés, e : f.é.m. des sources (loi des mailles).
 */
export class SystemeMNA {
  readonly taille: number;
  readonly A: Float64Array;
  readonly b: Float64Array;

  constructor(
    readonly nbNoeuds: number,
    readonly nbBranches: number,
  ) {
    this.taille = nbNoeuds + nbBranches;
    this.A = new Float64Array(this.taille * this.taille);
    this.b = new Float64Array(this.taille);
  }

  reinitialiser(): void {
    this.A.fill(0);
    this.b.fill(0);
  }

  private ajouter(i: number, j: number, v: number): void {
    if (i < 0 || j < 0) return; // la masse n'a pas de ligne ni de colonne
    this.A[i * this.taille + j] += v;
  }

  /** Conductance g (en siemens) entre les nœuds a et b. */
  conductance(a: number, b: number, g: number): void {
    this.ajouter(a, a, g);
    this.ajouter(b, b, g);
    this.ajouter(a, b, -g);
    this.ajouter(b, a, -g);
  }

  /** Source de courant : le courant i sort du nœud a, traverse la source et entre dans le nœud b. */
  sourceCourant(a: number, b: number, i: number): void {
    if (a >= 0) this.b[a] -= i;
    if (b >= 0) this.b[b] += i;
  }

  /**
   * Source de tension (f.é.m. E, résistance interne r) entre a et b :
   *   v(a) − v(b) − r·j = E
   * où j est le courant de branche, compté de a vers b à travers la source.
   */
  sourceTension(a: number, b: number, branche: number, E: number, r: number): void {
    const k = this.nbNoeuds + branche;
    this.ajouter(a, k, 1);
    this.ajouter(b, k, -1);
    this.ajouter(k, a, 1);
    this.ajouter(k, b, -1);
    this.A[k * this.taille + k] -= r;
    this.b[k] += E;
  }

  /** Résout le système (les matrices sont recopiées pour pouvoir être réutilisées). */
  resoudre(): Float64Array | null {
    return resoudreLineaire(this.A.slice(), this.b.slice(), this.taille);
  }
}
