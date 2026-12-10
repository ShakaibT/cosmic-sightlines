/**
 * Float64 scene graph. Every object is a node positioned relative to a parent, in km, ICRS axes.
 * Relative positions are computed through the lowest common ancestor, so two objects near Earth
 * are differenced using Earth-relative numbers (exact to micrometres) even though Earth itself
 * sits ~2.5e17 km from the root. This is what makes camera-relative ("floating origin")
 * rendering precise: nothing large is ever subtracted from something large unless it has to be.
 */
import { sub, type Vec3 } from './vec';

export interface NodeDef {
  id: string;
  parent: string | null;
}

export class NodeGraph {
  private readonly parent = new Map<string, string | null>();
  private readonly offset = new Map<string, Vec3>();
  private readonly depth = new Map<string, number>();

  constructor(defs: NodeDef[]) {
    for (const d of defs) {
      this.parent.set(d.id, d.parent);
      this.offset.set(d.id, [0, 0, 0]);
    }
    for (const d of defs) {
      let n = 0;
      for (let p = d.parent; p; p = this.parent.get(p) ?? null) {
        if (!this.parent.has(p)) throw new Error(`node ${d.id}: unknown ancestor ${p}`);
        n++;
      }
      this.depth.set(d.id, n);
    }
  }

  /** Add a node after construction (image targets arrive once their manifest has loaded). */
  add(def: NodeDef): void {
    if (this.parent.has(def.id)) return;
    if (def.parent !== null && !this.parent.has(def.parent)) throw new Error(`node ${def.id}: unknown parent ${def.parent}`);
    this.parent.set(def.id, def.parent);
    this.offset.set(def.id, [0, 0, 0]);
    this.depth.set(def.id, def.parent === null ? 0 : this.depth.get(def.parent)! + 1);
  }

  /** Move a node under a different parent. Its offset is left as it was; set it afterwards. */
  reparent(id: string, parent: string): void {
    if (!this.parent.has(id) || !this.parent.has(parent) || id === parent) throw new Error(`cannot move node ${id} under ${parent}`);
    this.parent.set(id, parent);
    this.depth.set(id, this.depth.get(parent)! + 1);
  }

  has(id: string): boolean {
    return this.parent.has(id);
  }
  /** Set a node's position relative to its parent (km). */
  set(id: string, pos: Vec3): void {
    if (!this.parent.has(id)) throw new Error(`unknown node ${id}`);
    this.offset.set(id, pos);
  }
  local(id: string): Vec3 {
    return this.offset.get(id)!;
  }

  /** Position of `a` relative to `b` in km. */
  relative(a: string, b: string): Vec3 {
    let da = this.depth.get(a), db = this.depth.get(b);
    if (da === undefined || db === undefined) throw new Error(`unknown node ${da === undefined ? a : b}`);
    const sa: Vec3 = [0, 0, 0], sb: Vec3 = [0, 0, 0];
    let na: string = a, nb: string = b;
    const up = (n: string, acc: Vec3): string => {
      const o = this.offset.get(n)!;
      acc[0] += o[0]; acc[1] += o[1]; acc[2] += o[2];
      return this.parent.get(n)!;
    };
    while (da > db) { na = up(na, sa); da--; }
    while (db > da) { nb = up(nb, sb); db--; }
    while (na !== nb) { na = up(na, sa); nb = up(nb, sb); }
    return sub(sa, sb);
  }

  /** Naive position relative to the root: sums every offset. Only for tests and diagnostics. */
  absolute(id: string): Vec3 {
    const acc: Vec3 = [0, 0, 0];
    for (let n: string | null = id; n; n = this.parent.get(n) ?? null) {
      const o = this.offset.get(n)!;
      acc[0] += o[0]; acc[1] += o[1]; acc[2] += o[2];
    }
    return acc;
  }
}
