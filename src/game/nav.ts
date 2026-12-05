import { Config } from './config';
import type { Room, TileCoord, Vec2, WoodsTree } from './types';
import {
  FOREST_GATES,
  type ForestGateDef,
  type ForestWing,
  estimateForestTravelDist,
  isPointInForest,
} from './worldGeometry';

export interface CollidableActor {
  id: string | number;
  x: number;
  y: number;
  radius: number;
}

/**
 * Single Source of Truth 18x32 6-Room Mansion Tile Map + 3-Sided Cursed Forest (North, West, East),
 * Corner-Safe A* Pathfinding (mansion interior) + Multi-Gate Forest Bridging (North/West/East Gates),
 * and Sub-Stepped Circle-vs-Tile-AABB + Circle-vs-Tree Collision Resolution.
 * Tile types: 0 = Corridor, 1 = Solid Wall, 2 = Room Floor, 3 = Doorway, 4 = Forest/Hell Gate.
 */
export class GridNav {
  readonly cols = Config.COLS;
  readonly rows = Config.ROWS;
  readonly tile = Config.TILE;
  readonly map: Uint8Array[];
  private woodsTrees: readonly WoodsTree[] = [];
  private accountLevel = 1;

  constructor() {
    this.map = this.buildTileMap();
  }

  setAccountLevel(level: number): void {
    this.accountLevel = Math.max(1, Math.min(30, Math.round(level || 1)));
  }

  getAccountLevel(): number {
    return this.accountLevel;
  }

  isWestGateUnlocked(): boolean {
    return this.accountLevel >= 6;
  }

  isEastGateUnlocked(): boolean {
    return this.accountLevel >= 10;
  }

  isHellZoneUnlocked(): boolean {
    return this.accountLevel >= 10;
  }

  isForestWingUnlocked(wing: ForestWing): boolean {
    if (wing === 'west') return this.isWestGateUnlocked();
    if (wing === 'east') return this.isEastGateUnlocked();
    return true;
  }

  setWoodsTrees(trees: readonly WoodsTree[]): void {
    this.woodsTrees = trees;
  }

  private buildTileMap(): Uint8Array[] {
    const m = Array.from({ length: this.rows }, () => new Uint8Array(this.cols));
    for (let r = 0; r < this.rows; r++) {
      for (let c = 0; c < this.cols; c++) {
        // Outer boundary walls
        if (r === 0 || r === this.rows - 1 || c === 0 || c === this.cols - 1) {
          m[r][c] = 1;
          continue;
        }
        // Central vertical spine corridor: cols 7..10 (160px wide)
        // Grand West-East Forest Corridor: rows 19..21 (120px tall)
        if ((c >= 7 && c <= 10) || (r >= 19 && r <= 21)) {
          m[r][c] = 0;
          continue;
        }
        // Inner vertical room walls (col 6 & col 11) and horizontal tier dividers (rows 9, 18, 22)
        const isInnerV = c === 6 || c === 11;
        const isInnerH = r === 9 || r === 18 || r === 22;
        if (isInnerV || isInnerH) {
          m[r][c] = 1;
        } else {
          m[r][c] = 2; // 6 equal 5x8 Room interiors (rows 1..8, 10..17, 23..30)
        }
      }
    }

    // 6 generous 2-tile-wide (80px) vertical doorways facing the central spine corridor
    // Tier 1 — North Rooms (0 & 1)
    m[4][6] = 3;
    m[5][6] = 3;
    m[4][11] = 3;
    m[5][11] = 3;
    // Tier 2 — Mid Rooms (2 & 3)
    m[13][6] = 3;
    m[14][6] = 3;
    m[13][11] = 3;
    m[14][11] = 3;
    // Tier 3 — South Rooms (4 & 5)
    m[26][6] = 3;
    m[27][6] = 3;
    m[26][11] = 3;
    m[27][11] = 3;

    // 1. NORTH FOREST GATE (cols 7..10, row 0 — 160px wide)
    m[0][7] = 4;
    m[0][8] = 4;
    m[0][9] = 4;
    m[0][10] = 4;

    // 2. WEST FOREST GATE (col 0, rows 19..21 — 120px wide)
    m[19][0] = 4;
    m[20][0] = 4;
    m[21][0] = 4;

    // 3. EAST FOREST GATE (col 17, rows 19..21 — 120px wide)
    m[19][17] = 4;
    m[20][17] = 4;
    m[21][17] = 4;

    // 4. SOUTH HELL ZONE GATE (cols 7..10, row 31 — 160px wide, unlocks at Account Lv.10)
    m[31][7] = 4;
    m[31][8] = 4;
    m[31][9] = 4;
    m[31][10] = 4;

    return m;
  }

  toTile(x: number, y: number): TileCoord {
    return {
      c: Math.max(0, Math.min(this.cols - 1, Math.floor(x / this.tile))),
      r: Math.max(0, Math.min(this.rows - 1, Math.floor(y / this.tile))),
    };
  }

  tileCenter(c: number, r: number): Vec2 {
    return { x: (c + 0.5) * this.tile, y: (r + 0.5) * this.tile };
  }

  isTileBlocked(
    c: number,
    r: number,
    rooms: readonly Room[],
    actor: Pick<CollidableActor, 'id'>,
    isMonster: boolean,
  ): boolean {
    if (c < 0 || c >= this.cols || r < 0 || r >= this.rows) return true;
    const val = this.map[r][c];
    if (val === 1) return true;
    if (val === 4) {
      if (c === 0 && r >= 19 && r <= 21) return !this.isWestGateUnlocked();
      if (c === this.cols - 1 && r >= 19 && r <= 21) return !this.isEastGateUnlocked();
      if (r === this.rows - 1 && c >= 7 && c <= 10) return !this.isHellZoneUnlocked();
      return false;
    }
    if (val === 3) {
      for (const rm of rooms) {
        if (c === rm.doorCol && (r === rm.doorRows[0] || r === rm.doorRows[1])) {
          if (rm.doorBroken) return false;
          if (rm.ownerId === null && rm.doorOpenAmt > 0.55 && !(rm.tempClosedT && rm.tempClosedT > 0)) {
            return false;
          }
          if (isMonster) return true;
          if (rm.ownerId === null || rm.ownerId === actor.id) return false;
          return true;
        }
      }
    }
    return false;
  }

  private pickUnlockedTransitionGate(
    sx: number,
    sy: number,
    tx: number,
    ty: number,
    avoidThreat?: { x: number; y: number; weight?: number },
  ): ForestGateDef {
    const startInForest = isPointInForest(sx, sy);
    const goalInForest = isPointInForest(tx, ty);
    let best = FOREST_GATES[0];
    let bestScore = Number.POSITIVE_INFINITY;
    for (let i = 0; i < FOREST_GATES.length; i++) {
      const g = FOREST_GATES[i];
      if (!this.isForestWingUnlocked(g.id)) continue;
      const leg1 = startInForest
        ? estimateForestTravelDist(sx, sy, g.outsideX, g.outsideY)
        : Math.hypot(g.insideX - sx, g.insideY - sy);
      const leg2 = goalInForest
        ? estimateForestTravelDist(g.outsideX, g.outsideY, tx, ty)
        : Math.hypot(tx - g.insideX, ty - g.insideY);
      let score = leg1 + leg2;
      if (avoidThreat) {
        const threatDistToGate = Math.hypot(g.x - avoidThreat.x, g.y - avoidThreat.y);
        const weight = avoidThreat.weight ?? 420;
        if (threatDistToGate < 260) {
          score += ((260 - threatDistToGate) / 260) * weight;
        }
        const segDx = g.outsideX - sx;
        const segDy = g.outsideY - sy;
        const segLenSq = segDx * segDx + segDy * segDy;
        if (segLenSq > 400) {
          const t = Math.max(
            0,
            Math.min(1, ((avoidThreat.x - sx) * segDx + (avoidThreat.y - sy) * segDy) / segLenSq),
          );
          const px = sx + segDx * t;
          const py = sy + segDy * t;
          const perpDist = Math.hypot(avoidThreat.x - px, avoidThreat.y - py);
          if (perpDist < 120) {
            score += ((120 - perpDist) / 120) * (weight * 0.85);
          }
        }
      }
      if (score < bestScore) {
        bestScore = score;
        best = g;
      }
    }
    return best;
  }

  /**
   * Computes a lightweight waypoint list between two points that are both inside the 3-sided forest,
   * automatically routing around the NW / NE outer mansion corners when moving between wings.
   */
  private buildForestToForestPath(sx: number, sy: number, tx: number, ty: number): Vec2[] {
    const westOpen = this.isWestGateUnlocked();
    const eastOpen = this.isEastGateUnlocked();
    let cTx = tx;
    let cTy = ty;
    if (!westOpen && cTx < 0 && cTy >= -20) {
      cTx = 24;
      cTy = -95;
    }
    if (!eastOpen && cTx > Config.WORLD_W && cTy >= -20) {
      cTx = Config.WORLD_W - 24;
      cTy = -95;
    }

    const startWest = sx < 0 && sy >= 0;
    const startEast = sx > Config.WORLD_W && sy >= 0;
    const goalWest = cTx < 0 && cTy >= 0;
    const goalEast = cTx > Config.WORLD_W && cTy >= 0;

    if (startWest && goalEast) {
      return [
        { x: -110, y: -95 },
        { x: Config.WORLD_W + 110, y: -95 },
        { x: cTx, y: cTy },
      ];
    }
    if (startEast && goalWest) {
      return [
        { x: Config.WORLD_W + 110, y: -95 },
        { x: -110, y: -95 },
        { x: cTx, y: cTy },
      ];
    }
    if ((startWest && cTy < 0 && cTx > 0) || (goalWest && sy < 0 && sx > 0)) {
      return [
        { x: -95, y: -95 },
        { x: cTx, y: cTy },
      ];
    }
    if ((startEast && cTy < 0 && cTx < Config.WORLD_W) || (goalEast && sy < 0 && sx < Config.WORLD_W)) {
      return [
        { x: Config.WORLD_W + 95, y: -95 },
        { x: cTx, y: cTy },
      ];
    }
    return [{ x: cTx, y: cTy }];
  }

  findPath(
    sx: number,
    sy: number,
    tx: number,
    ty: number,
    rooms: readonly Room[],
    actor: Pick<CollidableActor, 'id'>,
    isMonster: boolean,
    avoidThreat?: { x: number; y: number; weight?: number },
  ): Vec2[] {
    const startInHell = sy >= Config.WORLD_H;
    const goalInHell = ty >= Config.WORLD_H;
    const HELL_GATE_X = 360;
    const HELL_GATE_IN_Y = Config.WORLD_H - 26;
    const HELL_GATE_OUT_Y = Config.WORLD_H + 26;

    // 0. Both inside the bottom Hell Zone
    if (startInHell && goalInHell) {
      return [{ x: tx, y: ty }];
    }

    // 0b. Leaving bottom Hell Zone back into Mansion (or Forest) via South Gate
    if (startInHell && !goalInHell) {
      const rest = this.findPath(
        HELL_GATE_X,
        HELL_GATE_IN_Y,
        tx,
        ty,
        rooms,
        actor,
        isMonster,
        avoidThreat,
      );
      return [{ x: HELL_GATE_X, y: HELL_GATE_OUT_Y }, { x: HELL_GATE_X, y: HELL_GATE_IN_Y }, ...rest];
    }

    // 0c. Heading from Mansion (or Forest) down into bottom Hell Zone via South Gate
    if (!startInHell && goalInHell) {
      if (!this.isHellZoneUnlocked()) {
        return this.findPath(
          sx,
          sy,
          Config.CENTER_X,
          Config.CENTER_Y,
          rooms,
          actor,
          isMonster,
          avoidThreat,
        );
      }
      const toGate = this.findPath(
        sx,
        sy,
        HELL_GATE_X,
        HELL_GATE_IN_Y,
        rooms,
        actor,
        isMonster,
        avoidThreat,
      );
      return [...toGate, { x: HELL_GATE_X, y: HELL_GATE_OUT_Y }, { x: tx, y: ty }];
    }

    const startInForest = isPointInForest(sx, sy);
    const goalInForest = isPointInForest(tx, ty);

    // 1. Both in the 3-sided Cursed Forest
    if (startInForest && goalInForest) {
      return this.buildForestToForestPath(sx, sy, tx, ty);
    }

    // 2. Returning from 3-sided Forest into the Mansion via best unlocked Forest Gate
    if (startInForest && !goalInForest) {
      const gate = this.pickUnlockedTransitionGate(sx, sy, tx, ty, avoidThreat);
      const approach = this.buildForestToForestPath(sx, sy, gate.outsideX, gate.outsideY);
      const innerPath = this.findMansionPath(
        gate.insideX,
        gate.insideY,
        tx,
        ty,
        rooms,
        actor,
        isMonster,
      );
      return [...approach, { x: gate.insideX, y: gate.insideY }, ...innerPath];
    }

    // 3. Heading from Mansion out into any unlocked wing of the 3-sided Forest
    if (!startInForest && goalInForest) {
      const gate = this.pickUnlockedTransitionGate(sx, sy, tx, ty, avoidThreat);
      const toGate = this.findMansionPath(
        sx,
        sy,
        gate.insideX,
        gate.insideY,
        rooms,
        actor,
        isMonster,
      );
      const outerLeg = this.buildForestToForestPath(gate.outsideX, gate.outsideY, tx, ty);
      return [...toGate, { x: gate.outsideX, y: gate.outsideY }, ...outerLeg];
    }

    // 4. Both inside Mansion
    return this.findMansionPath(sx, sy, tx, ty, rooms, actor, isMonster);
  }

  private findMansionPath(
    sx: number,
    sy: number,
    tx: number,
    ty: number,
    rooms: readonly Room[],
    actor: Pick<CollidableActor, 'id'>,
    isMonster: boolean,
  ): Vec2[] {
    const start = this.toTile(sx, sy);
    const goal = this.toTile(tx, ty);
    if (start.c === goal.c && start.r === goal.r) return [{ x: tx, y: ty }];

    const key = (c: number, r: number) => r * this.cols + c;
    const startK = key(start.c, start.r);
    const goalK = key(goal.c, goal.r);
    const total = this.cols * this.rows;

    const open: number[] = [startK];
    const inOpen = new Uint8Array(total);
    const closed = new Uint8Array(total);
    const gScore = new Float32Array(total).fill(1e9);
    const fScore = new Float32Array(total).fill(1e9);
    const cameFrom = new Int16Array(total).fill(-1);

    gScore[startK] = 0;
    fScore[startK] = Math.hypot(goal.c - start.c, goal.r - start.r);
    inOpen[startK] = 1;

    const dirs: ReadonlyArray<readonly [number, number, number]> = [
      [1, 0, 1],
      [-1, 0, 1],
      [0, 1, 1],
      [0, -1, 1],
      [1, 1, 1.414],
      [1, -1, 1.414],
      [-1, 1, 1.414],
      [-1, -1, 1.414],
    ];

    let bestNode = startK;
    let bestDist = fScore[startK];
    let iters = 0;

    while (open.length > 0 && iters++ < 480) {
      let bestIdx = 0;
      for (let i = 1; i < open.length; i++) {
        if (fScore[open[i]] < fScore[open[bestIdx]]) bestIdx = i;
      }
      const cur = open[bestIdx];
      open.splice(bestIdx, 1);
      inOpen[cur] = 0;
      closed[cur] = 1;

      const cc = cur % this.cols;
      const cr = (cur - cc) / this.cols;
      const hCur = Math.hypot(goal.c - cc, goal.r - cr);
      if (hCur < bestDist) {
        bestDist = hCur;
        bestNode = cur;
      }
      if (cur === goalK) {
        bestNode = cur;
        break;
      }

      for (const [dc, dr, cost] of dirs) {
        const nc = cc + dc;
        const nr = cr + dr;
        if (nc < 0 || nc >= this.cols || nr < 0 || nr >= this.rows) continue;
        const nk = key(nc, nr);
        if (closed[nk]) continue;
        if (this.isTileBlocked(nc, nr, rooms, actor, isMonster)) continue;
        if (dc !== 0 && dr !== 0) {
          if (
            this.isTileBlocked(cc + dc, cr, rooms, actor, isMonster) ||
            this.isTileBlocked(cc, cr + dr, rooms, actor, isMonster)
          ) {
            continue;
          }
        }

        const tentG = gScore[cur] + cost;
        if (tentG < gScore[nk]) {
          cameFrom[nk] = cur;
          gScore[nk] = tentG;
          fScore[nk] = tentG + Math.hypot(goal.c - nc, goal.r - nr);
          if (!inOpen[nk]) {
            open.push(nk);
            inOpen[nk] = 1;
          }
        }
      }
    }

    const path: Vec2[] = [];
    let node = bestNode;
    while (node !== -1 && node !== startK) {
      const nc = node % this.cols;
      const nr = (node - nc) / this.cols;
      path.push(this.tileCenter(nc, nr));
      node = cameFrom[node];
    }
    path.reverse();
    if (bestNode === goalK && path.length > 0) {
      path[path.length - 1] = { x: tx, y: ty };
    }
    return path;
  }

  /**
   * Zero-allocation local obstacle-avoidance steering for the 3-sided Cursed Forest.
   * Blends smooth tangential tree-skirt steering around nearby trunks in the forward cone
   * so both Survivor bots and Monster glide around trees instead of colliding head-on.
   */
  computeTreeAvoidanceSteer(
    x: number,
    y: number,
    radius: number,
    dirX: number,
    dirY: number,
    out: Vec2,
  ): void {
    const mag = Math.hypot(dirX, dirY);
    if (mag < 0.001) {
      out.x = 0;
      out.y = 0;
      return;
    }
    const nx = dirX / mag;
    const ny = dirY / mag;
    let avoidX = 0;
    let avoidY = 0;

    if (y < 60 || x < 60 || x > Config.WORLD_W - 60) {
      const lookAhead = 64;
      for (let i = 0; i < this.woodsTrees.length; i++) {
        const tree = this.woodsTrees[i];
        const toTx = tree.x - x;
        const toTy = tree.y - y;
        const clearR = radius + tree.r + 16;
        const maxRange = lookAhead + clearR;
        const distSq = toTx * toTx + toTy * toTy;
        if (distSq > maxRange * maxRange || distSq < 0.001) continue;

        const dist = Math.sqrt(distSq);
        const along = toTx * nx + toTy * ny;
        // Only steer around trees ahead or grazing our flank
        if (along < -tree.r * 0.5 || along > lookAhead + tree.r) continue;

        const cross = toTx * ny - toTy * nx; // signed perpendicular offset
        const perpAbs = Math.abs(cross);
        if (perpAbs >= clearR) continue;

        const urgency = (1 - Math.max(0, dist - clearR) / lookAhead) * (1 - perpAbs / clearR);
        // Push away from the trunk center AND tangentially around the clearer side
        const sideSign = cross >= 0 ? -1 : 1; // if tree is to the right (+cross), steer left (-ny, +nx)
        const tanX = -ny * sideSign;
        const tanY = nx * sideSign;
        const pushX = -toTx / dist;
        const pushY = -toTy / dist;
        const w = Math.min(1.6, urgency * 1.45);
        avoidX += (tanX * 0.78 + pushX * 0.22) * w;
        avoidY += (tanY * 0.78 + pushY * 0.22) * w;
      }
    }

    const bx = nx + avoidX;
    const by = ny + avoidY;
    const bMag = Math.hypot(bx, by);
    if (bMag > 0.001) {
      out.x = bx / bMag;
      out.y = by / bMag;
    } else {
      out.x = nx;
      out.y = ny;
    }
  }

  /**
   * Probes whether a small candidate position is completely unobstructed by tiles or trees.
   */
  private isPosClear(
    x: number,
    y: number,
    r: number,
    rooms: readonly Room[],
    ent: CollidableActor,
    isMonster: boolean,
  ): boolean {
    const t = this.tile;
    if (x + r > 0 && x - r < Config.WORLD_W && y + r > 0 && y - r < Config.WORLD_H) {
      const minC = Math.max(0, Math.floor((x - r) / t));
      const maxC = Math.min(this.cols - 1, Math.floor((x + r) / t));
      const minR = Math.max(0, Math.floor((y - r) / t));
      const maxR = Math.min(this.rows - 1, Math.floor((y + r) / t));
      for (let row = minR; row <= maxR; row++) {
        for (let col = minC; col <= maxC; col++) {
          if (!this.isTileBlocked(col, row, rooms, ent, isMonster)) continue;
          const bx = col * t;
          const by = row * t;
          const cx = Math.max(bx, Math.min(x, bx + t));
          const cy = Math.max(by, Math.min(y, by + t));
          const dx = x - cx;
          const dy = y - cy;
          if (dx * dx + dy * dy < (r - 0.5) * (r - 0.5)) return false;
        }
      }
    }
    if (y < 40 || x < 40 || x > Config.WORLD_W - 40) {
      if (
        x < Config.WOODS_MIN_X + r ||
        x > Config.WOODS_MAX_X - r ||
        y < Config.WOODS_MIN_Y + r
      ) {
        return false;
      }
      if ((x < 0 || x > Config.WORLD_W) && y > Config.WOODS_FLANK_MAX_Y - r) {
        return false;
      }
      if (!this.isWestGateUnlocked() && x < 0 && y > -r) {
        return false;
      }
      if (!this.isEastGateUnlocked() && x > Config.WORLD_W && y > -r) {
        return false;
      }
      for (let i = 0; i < this.woodsTrees.length; i++) {
        const tree = this.woodsTrees[i];
        const dx = x - tree.x;
        const dy = y - tree.y;
        const minD = r + tree.r - 0.5;
        if (dx * dx + dy * dy < minD * minD) return false;
      }
    }
    if (!this.isHellZoneUnlocked() && y > Config.WORLD_H - this.tile - r) {
      return false;
    }
    return true;
  }

  moveWithCollision(
    ent: CollidableActor,
    dx: number,
    dy: number,
    rooms: readonly Room[],
    isMonster: boolean,
  ): void {
    const dist = Math.hypot(dx, dy);
    if (dist < 0.0001) return;
    const nx = dx / dist;
    const ny = dy / dist;
    const steps = Math.max(1, Math.ceil(dist / 6));
    const sx = dx / steps;
    const sy = dy / steps;
    const stepDist = dist / steps;
    const perpX = -ny;
    const perpY = nx;

    for (let s = 0; s < steps; s++) {
      const prevX = ent.x;
      const prevY = ent.y;
      ent.x += sx;
      ent.y += sy;
      this.resolveTileCollisions(ent, rooms, isMonster);

      // Smooth wall-corner & tree-trunk tangential corner-sliding when direct movement snags
      const movedX = ent.x - prevX;
      const movedY = ent.y - prevY;
      const forwardProgress = movedX * nx + movedY * ny;
      const lateralMove = Math.abs(movedX * perpX + movedY * perpY);

      if (forwardProgress < stepDist * 0.45 && lateralMove < stepDist * 0.35) {
        // Probe left & right corner-assist offsets (tight wall corners first, then wider tree-trunk skirt)
        const probeAhead = Math.min(18, ent.radius + 4);
        const probeSide = Math.min(22, ent.radius + 6);
        let leftClear = this.isPosClear(
          prevX + nx * probeAhead + perpX * probeSide,
          prevY + ny * probeAhead + perpY * probeSide,
          ent.radius,
          rooms,
          ent,
          isMonster,
        );
        let rightClear = this.isPosClear(
          prevX + nx * probeAhead - perpX * probeSide,
          prevY + ny * probeAhead - perpY * probeSide,
          ent.radius,
          rooms,
          ent,
          isMonster,
        );

        // If blocked dead-center on a wide tree trunk or pillar, probe wider tangential skirt & lateral clearance
        if (!leftClear && !rightClear) {
          const wideSide = ent.radius + 26;
          leftClear = this.isPosClear(
            prevX + nx * 6 + perpX * wideSide,
            prevY + ny * 6 + perpY * wideSide,
            ent.radius,
            rooms,
            ent,
            isMonster,
          );
          rightClear = this.isPosClear(
            prevX + nx * 6 - perpX * wideSide,
            prevY + ny * 6 - perpY * wideSide,
            ent.radius,
            rooms,
            ent,
            isMonster,
          );
        }

        let slideSign = 0;
        if (leftClear && !rightClear) slideSign = 1;
        else if (rightClear && !leftClear) slideSign = -1;
        else if (leftClear && rightClear) {
          // Tie-break deterministically so an entity hitting dead-center glides smoothly around one side without jittering
          const latSigned = movedX * perpX + movedY * perpY;
          slideSign = Math.abs(latSigned) > 0.01 ? (latSigned > 0 ? 1 : -1) : 1;
        }

        if (slideSign !== 0) {
          const slideAmt = stepDist * 0.78;
          ent.x += perpX * slideSign * slideAmt;
          ent.y += perpY * slideSign * slideAmt;
          this.resolveTileCollisions(ent, rooms, isMonster);
        }
      }
    }
  }

  private resolveTileCollisions(
    ent: CollidableActor,
    rooms: readonly Room[],
    isMonster: boolean,
  ): void {
    const r = ent.radius;
    const t = this.tile;
    for (let iter = 0; iter < 2; iter++) {
      // 1. Mansion tile collisions whenever entity overlaps the [0..WORLD_W] x [0..WORLD_H] footprint
      if (
        ent.x + r > 0 &&
        ent.x - r < Config.WORLD_W &&
        ent.y + r > 0 &&
        ent.y - r < Config.WORLD_H
      ) {
        const minC = Math.max(0, Math.floor((ent.x - r) / t));
        const maxC = Math.min(this.cols - 1, Math.floor((ent.x + r) / t));
        const minR = Math.max(0, Math.floor((ent.y - r) / t));
        const maxR = Math.min(this.rows - 1, Math.floor((ent.y + r) / t));

        for (let row = minR; row <= maxR; row++) {
          for (let col = minC; col <= maxC; col++) {
            if (!this.isTileBlocked(col, row, rooms, ent, isMonster)) continue;
            const bx = col * t;
            const by = row * t;
            const cx = Math.max(bx, Math.min(ent.x, bx + t));
            const cy = Math.max(by, Math.min(ent.y, by + t));
            const dx = ent.x - cx;
            const dy = ent.y - cy;
            const dSq = dx * dx + dy * dy;
            if (dSq < r * r) {
              if (dSq > 0.0001) {
                const d = Math.sqrt(dSq);
                const pen = r - d;
                ent.x += (dx / d) * pen;
                ent.y += (dy / d) * pen;
              } else {
                const dl = ent.x - bx;
                const dr = bx + t - ent.x;
                const dt = ent.y - by;
                const db = by + t - ent.y;
                const m = Math.min(dl, dr, dt, db);
                if (m === dl) ent.x = bx - r;
                else if (m === dr) ent.x = bx + t + r;
                else if (m === dt) ent.y = by - r;
                else ent.y = by + t + r;
              }
            }
          }
        }
      }

      // 2. 3-Sided Cursed Forest outer bounds & circular tree trunk collisions (North, West, East)
      if (ent.y < 40 || ent.x < 40 || ent.x > Config.WORLD_W - 40) {
        if (ent.x < Config.WOODS_MIN_X + r) ent.x = Config.WOODS_MIN_X + r;
        if (ent.x > Config.WOODS_MAX_X - r) ent.x = Config.WOODS_MAX_X - r;
        if (ent.y < Config.WOODS_MIN_Y + r) ent.y = Config.WOODS_MIN_Y + r;

        // Clean southern ridge wall on West & East forest flanks so Hell Zone stays exclusively South-Gate accessible
        if ((ent.x < 0 || ent.x > Config.WORLD_W) && ent.y > Config.WOODS_FLANK_MAX_Y - r) {
          ent.y = Config.WOODS_FLANK_MAX_Y - r;
        }
        // Seal locked West (Lv.6) & East (Lv.10) forest wings against outer-corner wraparound
        if (!this.isWestGateUnlocked() && ent.x < 0 && ent.y > -r) {
          ent.y = -r;
        }
        if (!this.isEastGateUnlocked() && ent.x > Config.WORLD_W && ent.y > -r) {
          ent.y = -r;
        }

        // Smooth circular anti-stuck collision against stylized forest trees across all 3 wings
        for (let i = 0; i < this.woodsTrees.length; i++) {
          const tree = this.woodsTrees[i];
          const dx = ent.x - tree.x;
          const dy = ent.y - tree.y;
          const minDist = r + tree.r;
          const dSq = dx * dx + dy * dy;
          if (dSq < minDist * minDist) {
            if (dSq > 0.0001) {
              const d = Math.sqrt(dSq);
              const pen = minDist - d;
              ent.x += (dx / d) * pen;
              ent.y += (dy / d) * pen;
            } else {
              ent.y -= minDist;
            }
          }
        }
      }

      // 3. Hard-seal Southern Hell Zone Gate when Account Lv < 10
      if (
        !this.isHellZoneUnlocked() &&
        ent.x > -r &&
        ent.x < Config.WORLD_W + r &&
        ent.y > Config.WORLD_H - this.tile - r &&
        ent.y < Config.WORLD_H + r
      ) {
        ent.y = Config.WORLD_H - this.tile - r;
      }
    }
  }

  /**
   * Returns true if a single world point is opaque to Monster sight:
   * solid Mansion walls (tile 1), intact closed room doors (tile 3), or Forest tree trunks.
   * Strictly zero allocations.
   */
  isVisionPointBlocked(px: number, py: number, rooms: readonly Room[]): boolean {
    if (px >= 0 && px < Config.WORLD_W && py >= 0 && py < Config.WORLD_H) {
      const c = Math.floor(px / this.tile);
      const r = Math.floor(py / this.tile);
      if (r >= 0 && r < this.rows && c >= 0 && c < this.cols) {
        const val = this.map[r][c];
        if (val === 1) return true;
        if (val === 3) {
          for (let i = 0; i < rooms.length; i++) {
            const rm = rooms[i];
            if (c === rm.doorCol && (r === rm.doorRows[0] || r === rm.doorRows[1])) {
              if (rm.doorBroken) return false;
              if (rm.ownerId === null && rm.doorOpenAmt > 0.55 && !(rm.tempClosedT && rm.tempClosedT > 0)) {
                return false;
              }
              return true;
            }
          }
          return true;
        }
      }
      return false;
    }

    // Forest tree trunks occlude line-of-sight cleanly
    if (py < 24 || px < 24 || px > Config.WORLD_W - 24) {
      for (let i = 0; i < this.woodsTrees.length; i++) {
        const tree = this.woodsTrees[i];
        const dx = px - tree.x;
        const dy = py - tree.y;
        const occR = tree.r + 3;
        if (dx * dx + dy * dy <= occR * occR) {
          return true;
        }
      }
    }
    return false;
  }

  /**
   * Zero-allocation unobstructed line-of-sight check between two world positions.
   * Blocked by Mansion walls, intact closed doors, and Forest tree trunks.
   */
  hasLineOfSight(
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    rooms: readonly Room[],
  ): boolean {
    const dx = x2 - x1;
    const dy = y2 - y1;
    const dist = Math.hypot(dx, dy);
    if (dist <= 12) return true;
    const step = 10;
    const steps = Math.ceil(dist / step);
    const inv = 1 / steps;
    for (let i = 1; i < steps; i++) {
      const t = i * inv;
      if (this.isVisionPointBlocked(x1 + dx * t, y1 + dy * t, rooms)) {
        return false;
      }
    }
    return true;
  }

  /**
   * Casts a short sight ray along `angle` up to `maxDist`, returning the unobstructed distance.
   * Used by the renderer to clip the Monster's Canvas 2D vision cone cleanly against walls & trees.
   */
  castVisionRay(
    ox: number,
    oy: number,
    angle: number,
    maxDist: number,
    rooms: readonly Room[],
  ): number {
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const step = 12;
    for (let d = step; d < maxDist; d += step) {
      if (this.isVisionPointBlocked(ox + cos * d, oy + sin * d, rooms)) {
        return Math.max(10, d - step * 0.45);
      }
    }
    return maxDist;
  }
}
