/**
 * 84-Layer Commercial Live2D ArtMesh Vertex Deformer.
 *
 * Implements:
 *  1. Unified Body -> Neck (16x36 high-density) -> Head Forward Kinematics (Pitfall A fix: zero detachment!)
 *  2. Unified Torso -> Shoulder -> Elbow -> Wrist -> Mitu Plushie Forward Kinematics (zero elbow gap!)
 *  3. Zero linear `tiltShearY` diagonal eye shear (Pitfall B fix: pure AngleZ roll + cos(yaw) foreshortening!)
 *  4. 4x4 Cubic Bézier Surface FFD for face_base cheek puff/jaw, 3-tier twin-tails S-waves,
 *     4-cluster front bangs, pleated skirt flare, ribbons, cords, bunny ears, and ahoge.
 *  5. 1D Cubic Bézier Path Deformer for upper lashes (blink fold + outer wing wiggle) & brows (Y/Angle/Form).
 */

import { clamp, evalBezierCurve1D, evalBezierSurface4x4 } from './bezierWarp';
import type { PhysicsOutputs, Point2D, RigAnchors, RigPartMeta, RigParams } from './types';

const DEG = Math.PI / 180;

export interface ArtMeshData {
  part: RigPartMeta;
  cols: number;
  rows: number;
  basePos: Float32Array;     // [x0, y0, x1, y1, ...] in 1024x1536 canvas space
  uvs: Float32Array;         // [u0, v0, ...] normalized within part bounds
  deformedPos: Float32Array; // mutated every frame
  indices: Uint16Array;      // triangle list
  wireIndices: Uint16Array;  // line list for wireframe visualization
}

export interface FrameKinematics {
  liveHeadPivot: Point2D;
  headYawRad: number;
  headPitchRad: number;
  headRollRad: number;
  cosYaw: number;
  bodyX: number;
  bodyY: number;
  bodyRollRad: number;
  // Articulated Left & Right arm FK live joints
  shR: Point2D;
  elR: Point2D;
  wrR: Point2D;
  plushPivot: Point2D;
  shRadR: number;
  elWorldRadR: number;
  wrWorldRadR: number;
  shL: Point2D;
  elL: Point2D;
  wrL: Point2D;
  shRadL: number;
  elWorldRadL: number;
  wrWorldRadL: number;
  // Active mouth evaluation
  activeMouth: 'closed' | 'A' | 'I' | 'U' | 'E' | 'O' | 'smile' | 'cat';
  mouthOpenScale: number;
  effEyeROpen: number;
  effEyeLOpen: number;
}

export function buildArtMesh(part: RigPartMeta): ArtMeshData {
  const cols = Math.max(2, part.meshCols || 6);
  const rows = Math.max(2, part.meshRows || 6);
  const vxCount = (cols + 1) * (rows + 1);
  const basePos = new Float32Array(vxCount * 2);
  const uvs = new Float32Array(vxCount * 2);
  const deformedPos = new Float32Array(vxCount * 2);

  const { x, y, w, h } = part.bounds;
  let ptr = 0;
  for (let r = 0; r <= rows; r++) {
    const v = r / rows;
    const py = y + v * h;
    for (let c = 0; c <= cols; c++) {
      const u = c / cols;
      const px = x + u * w;
      basePos[ptr] = px;
      basePos[ptr + 1] = py;
      uvs[ptr] = u;
      uvs[ptr + 1] = v;
      ptr += 2;
    }
  }
  deformedPos.set(basePos);

  const indices = new Uint16Array(cols * rows * 6);
  const wireIndices = new Uint16Array(cols * rows * 10);
  let ip = 0;
  let wp = 0;
  const stride = cols + 1;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const i00 = r * stride + c;
      const i10 = i00 + 1;
      const i01 = i00 + stride;
      const i11 = i01 + 1;
      // Two triangles
      indices[ip++] = i00; indices[ip++] = i10; indices[ip++] = i01;
      indices[ip++] = i10; indices[ip++] = i11; indices[ip++] = i01;
      // Wireframe edges (top, left, diagonal, plus bottom/right on boundary)
      wireIndices[wp++] = i00; wireIndices[wp++] = i10;
      wireIndices[wp++] = i00; wireIndices[wp++] = i01;
      wireIndices[wp++] = i10; wireIndices[wp++] = i01;
      wireIndices[wp++] = i10; wireIndices[wp++] = i11;
      wireIndices[wp++] = i01; wireIndices[wp++] = i11;
    }
  }

  return { part, cols, rows, basePos, uvs, deformedPos, indices, wireIndices };
}

function rotatePoint(x: number, y: number, px: number, py: number, rad: number): [number, number] {
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  const dx = x - px;
  const dy = y - py;
  return [px + dx * c - dy * s, py + dx * s + dy * c];
}

/**
 * Shared Body deformation helper used by BOTH torso/neck vertices AND live shoulder/head origins.
 * Anchored smoothly at hips/legs (y >= 820 stays rock-solid grounded!).
 */
export function evalBodyPoint(
  x: number,
  y: number,
  anchors: RigAnchors,
  params: RigParams,
  phys: PhysicsOutputs,
): [number, number] {
  const bx = anchors.bodyBase.x;
  const by = anchors.bodyBase.y;
  // Upper-body influence ramps smoothly from 0 at hip (y=830) to 1 at shoulder/neck (y<=410)
  const tUpper = clamp((by - y) / 420, 0, 1);
  const tSmooth = tUpper * tUpper * (3 - 2 * tUpper);

  const breath = (params.Breath * 0.45 + phys.breathWave * 0.55 - 0.5) * 2; // -1..1
  const bodyRoll = params.BodyAngleZ * DEG * 0.85 * tSmooth;
  const bodyShiftX = params.BodyAngleX * 1.15 * tSmooth;
  const bodyShiftY = params.BodyAngleY * 0.65 * tSmooth - breath * 3.4 * tSmooth;

  // Subtle ribcage expansion on inhale
  const chestBand = clamp(1 - Math.abs(y - 490) / 170, 0, 1);
  const ribExpandX = (x - bx) * (breath * 0.014 * chestBand);

  const [rx, ry] = rotatePoint(x + ribExpandX, y, bx, by, bodyRoll);
  return [rx + bodyShiftX, ry + bodyShiftY];
}

/**
 * 3-tier smooth Neck FK bend from `neckBase` up to `headPivot` (0% -> 45% -> 100%).
 * Ensures the neck cylinder bends organically into the tilted head with ZERO head-neck detachment.
 */
export function applyNeckDeform(
  x: number,
  y: number,
  anchors: RigAnchors,
  params: RigParams,
  phys: PhysicsOutputs,
): [number, number] {
  const [bx, by] = evalBodyPoint(x, y, anchors, params, phys);
  const [nBaseX, nBaseY] = evalBodyPoint(anchors.neckBase.x, anchors.neckBase.y, anchors, params, phys);

  const neckSpan = Math.max(12, anchors.neckBase.y - anchors.headPivot.y);
  const u = clamp((anchors.neckBase.y - y) / neckSpan, 0, 1);
  // Smooth cubic ramp: 0% at collar, ~45% mid-neck, 100% at head pivot
  const blend = u < 0.5 ? 1.8 * u * u : 1 - 1.8 * (1 - u) * (1 - u) * 0.92;
  const b = clamp(blend, 0, 1);

  // Realistic anatomical neck pivot: head turns on top of neck rather than sliding 10px sideways off the collar!
  const neckYawX = params.AngleX * 0.16 * b;
  const neckPitchY = params.AngleY * 0.22 * b;
  const neckRoll = params.AngleZ * DEG * 0.52 * b;

  const [rx, ry] = rotatePoint(bx, by, nBaseX, nBaseY, neckRoll);
  return [rx + neckYawX, ry + neckPitchY];
}

/** Compute shared per-frame FK joints & expression resolution once per frame. */
export function computeFrameKinematics(
  anchors: RigAnchors,
  params: RigParams,
  phys: PhysicsOutputs,
): FrameKinematics {
  const [hpX, hpY] = applyNeckDeform(anchors.headPivot.x, anchors.headPivot.y, anchors, params, phys);
  const headYawRad = params.AngleX * DEG;
  const headPitchRad = params.AngleY * DEG;
  const headRollRad = (params.AngleZ + params.BodyAngleZ * 0.35) * DEG;
  // Clamp foreshortening gently so anime face stays appealing at max angles
  const cosYaw = clamp(Math.cos(headYawRad * 0.85), 0.84, 1.0);

  // Live Shoulder -> Elbow -> Wrist FK (Right arm + Mitu plushie, restricted relaxed range!)
  const [shRx, shRy] = evalBodyPoint(anchors.shoulderR.x, anchors.shoulderR.y, anchors, params, phys);
  const shRClamped = clamp(params.ShoulderR, -6, 10);
  const elRClamped = clamp(params.ElbowR, -8, 12);
  const wrRClamped = clamp(params.WristR, -10, 10);
  const shRadR = (shRClamped + params.BodyAngleZ * 0.42) * DEG;
  const elWorldRadR = shRadR + elRClamped * DEG;
  const wrWorldRadR = elWorldRadR + wrRClamped * DEG;
  const [elRx, elRy] = rotatePoint(
    shRx + (anchors.elbowR.x - anchors.shoulderR.x),
    shRy + (anchors.elbowR.y - anchors.shoulderR.y),
    shRx, shRy, shRadR,
  );
  const [wrRx, wrRy] = rotatePoint(
    elRx + (anchors.wristR.x - anchors.elbowR.x),
    elRy + (anchors.wristR.y - anchors.elbowR.y),
    elRx, elRy, elWorldRadR,
  );
  const [plX, plY] = rotatePoint(
    wrRx + (anchors.plushieAnchor.x - anchors.wristR.x),
    wrRy + (anchors.plushieAnchor.y - anchors.wristR.y),
    wrRx, wrRy, wrWorldRadR,
  );

  // Live Shoulder -> Elbow -> Wrist FK (Left arm, restricted relaxed range!)
  const [shLx, shLy] = evalBodyPoint(anchors.shoulderL.x, anchors.shoulderL.y, anchors, params, phys);
  const shLClamped = clamp(params.ShoulderL, -10, 8);
  const elLClamped = clamp(params.ElbowL, -12, 10);
  const wrLClamped = clamp(params.WristL, -12, 12);
  const shRadL = (shLClamped + params.BodyAngleZ * 0.42) * DEG;
  const elWorldRadL = shRadL + elLClamped * DEG;
  const wrWorldRadL = elWorldRadL + wrLClamped * DEG;
  const [elLx, elLy] = rotatePoint(
    shLx + (anchors.elbowL.x - anchors.shoulderL.x),
    shLy + (anchors.elbowL.y - anchors.shoulderL.y),
    shLx, shLy, shRadL,
  );
  const [wrLx, wrLy] = rotatePoint(
    elLx + (anchors.wristL.x - anchors.elbowL.x),
    elLy + (anchors.wristL.y - anchors.elbowL.y),
    elLx, elLy, elWorldRadL,
  );

  // Resolve active AIUEO / Expression mouth shape from continuous blend parameters
  let activeMouth: FrameKinematics['activeMouth'] = 'closed';
  let mouthOpenScale = 1.0;
  if (params.MouthCat > 0.45 && params.MouthOpenY < 0.25) {
    activeMouth = 'cat';
  } else {
    const vScores: Array<[FrameKinematics['activeMouth'], number]> = [
      ['A', params.VowelA],
      ['I', params.VowelI],
      ['U', params.VowelU],
      ['E', params.VowelE],
      ['O', params.VowelO],
    ];
    vScores.sort((a, b) => b[1] - a[1]);
    if (vScores[0][1] > 0.22) {
      activeMouth = vScores[0][0];
      mouthOpenScale = clamp(0.45 + 0.65 * Math.max(vScores[0][1], params.MouthOpenY), 0.35, 1.15);
    } else if (params.MouthOpenY > 0.14) {
      if (params.MouthForm > 0.52 && params.MouthOpenY < 0.52) {
        activeMouth = 'I';
        mouthOpenScale = clamp(0.75 + 0.3 * params.MouthOpenY, 0.7, 1.1);
      } else if (params.MouthForm < -0.25) {
        activeMouth = params.MouthOpenY < 0.45 ? 'U' : 'O';
        mouthOpenScale = clamp(0.65 + 0.45 * params.MouthOpenY, 0.55, 1.15);
      } else if (params.MouthOpenY < 0.52) {
        activeMouth = 'E';
        mouthOpenScale = clamp(0.55 + 0.65 * params.MouthOpenY, 0.5, 1.08);
      } else {
        activeMouth = 'A';
        mouthOpenScale = clamp(0.55 + 0.55 * params.MouthOpenY, 0.55, 1.12);
      }
    } else if (params.MouthForm > 0.38) {
      activeMouth = 'smile';
    } else {
      activeMouth = 'closed';
    }
  }

  const effEyeROpen = clamp(params.EyeROpen * phys.blinkFactor, 0, 1.15);
  const effEyeLOpen = clamp(params.EyeLOpen * phys.blinkFactor, 0, 1.15);

  return {
    liveHeadPivot: { x: hpX, y: hpY },
    headYawRad,
    headPitchRad,
    headRollRad,
    cosYaw,
    bodyX: params.BodyAngleX,
    bodyY: params.BodyAngleY,
    bodyRollRad: params.BodyAngleZ * DEG,
    shR: { x: shRx, y: shRy },
    elR: { x: elRx, y: elRy },
    wrR: { x: wrRx, y: wrRy },
    plushPivot: { x: plX, y: plY },
    shRadR, elWorldRadR, wrWorldRadR,
    shL: { x: shLx, y: shLy },
    elL: { x: elLx, y: elLy },
    wrL: { x: wrLx, y: wrLy },
    shRadL, elWorldRadL, wrWorldRadL,
    activeMouth,
    mouthOpenScale,
    effEyeROpen,
    effEyeLOpen,
  };
}

/**
 * Head-plane 2.5D transform with ZERO linear `tiltShearY` (Pitfall B fix!).
 * Uses clean symmetric horizontal foreshortening (`cosYaw`), spherical depth parallax (`zDepth`),
 * and pure `headRollRad` rotation anchored strictly to `liveHeadPivot`.
 */
function transformHeadPoint(
  x: number,
  y: number,
  anchors: RigAnchors,
  fk: FrameKinematics,
  params: RigParams,
  zDepth: number,
): [number, number] {
  const dxFromCenter = x - anchors.headPivot.x;
  const dyFromCenter = y - anchors.headPivot.y;

  // Symmetric 2.5D spherical horizontal foreshortening + gentle vertical pitch arc (NO diagonal shear!)
  const fx = dxFromCenter * fk.cosYaw;
  const fy = dyFromCenter * (1 - Math.abs(fk.headPitchRad) * 0.08);

  // Parallax offset proportional to cohesive facial Z-depth (smooth 2.5D volume without layer separation!)
  const parX = params.AngleX * 0.44 * zDepth;
  const parY = params.AngleY * 0.34 * zDepth;

  const [rx, ry] = rotatePoint(
    fk.liveHeadPivot.x + fx + parX,
    fk.liveHeadPivot.y + fy + parY,
    fk.liveHeadPivot.x,
    fk.liveHeadPivot.y,
    fk.headRollRad,
  );
  return [rx, ry];
}

// Reusable 16-entry scratch buffers for 4x4 Bézier Surface FFD (zero GC churn per frame!)
const _cpX = new Float32Array(16);
const _cpY = new Float32Array(16);
const _cpBangsX = new Float32Array(16);
const _cpBangsY = new Float32Array(16);

function fillSWaveSurface(
  midSwing: number,
  tipSwing: number,
  ampX: number,
  flareBottom = 0,
  dstX: Float32Array = _cpX,
  dstY: Float32Array = _cpY,
): void {
  // Row 0 (v=0 root): locked at 0; Row 1..3 progress through coupled 2-link S-wave
  const rowShift = [
    0,
    midSwing * ampX * 0.32,
    midSwing * ampX * 0.85 + tipSwing * ampX * 0.25,
    midSwing * ampX * 0.95 + tipSwing * ampX * 1.15,
  ];
  const rowLift = [
    0,
    -Math.abs(midSwing) * ampX * 0.04,
    -Math.abs(midSwing) * ampX * 0.09,
    -Math.abs(tipSwing) * ampX * 0.14,
  ];
  for (let r = 0; r < 4; r++) {
    const fl = (r / 3) * (r / 3) * flareBottom;
    for (let c = 0; c < 4; c++) {
      const side = (c - 1.5) / 1.5; // -1..1
      const idx = r * 4 + c;
      dstX[idx] = rowShift[r] + side * fl;
      dstY[idx] = rowLift[r];
    }
  }
}

// Calibrated 5-joint (4-bone) rest spines for Right & Left Twin-Tails (1024x1536 canvas space)
const TT_SPINE_R: ReadonlyArray<readonly [number, number]> = [
  [370, 212],
  [322, 395],
  [218, 565],
  [216, 725],
  [182, 865],
];
const TT_SPINE_L: ReadonlyArray<readonly [number, number]> = [
  [645, 218],
  [696, 400],
  [805, 570],
  [798, 730],
  [826, 860],
];
const _ttQX = new Float32Array(5);
const _ttQY = new Float32Array(5);
const _ttCos = new Float32Array(4);
const _ttSin = new Float32Array(4);

function fillTipSpringSurface(swing: number, ampX: number, ampY = 0): void {
  // Anchored at BOTTOM (v=1, row 3) for upward-pointing bunny ears & ahoge!
  const rowShift = [
    swing * ampX * 1.0,
    swing * ampX * 0.55,
    swing * ampX * 0.18,
    0,
  ];
  const rowY = [
    Math.abs(swing) * ampY,
    Math.abs(swing) * ampY * 0.5,
    0,
    0,
  ];
  for (let r = 0; r < 4; r++) {
    for (let c = 0; c < 4; c++) {
      _cpX[r * 4 + c] = rowShift[r];
      _cpY[r * 4 + c] = rowY[r];
    }
  }
}

/** Deform all 84 ArtMeshes in-place for the current frame. */
export function deformAllMeshes(
  meshes: ArtMeshData[],
  anchors: RigAnchors,
  params: RigParams,
  phys: PhysicsOutputs,
  fk: FrameKinematics,
  explode: number,
): void {
  for (let m = 0; m < meshes.length; m++) {
    const mesh = meshes[m];
    const p = mesh.part;
    const id = p.id;
    const role = p.role;
    const base = mesh.basePos;
    const uv = mesh.uvs;
    const out = mesh.deformedPos;
    const nVerts = base.length >> 1;

    // Optional radial explode spread for inspecting all 84 meshes
    let exDx = 0;
    let exDy = 0;
    if (explode > 0.001) {
      const cx = p.bounds.x + p.bounds.w * 0.5;
      const cy = p.bounds.y + p.bounds.h * 0.5;
      const zSpread = (p.zIndex - 42) * 3.1;
      exDx = ((cx - 512) * 0.44 + zSpread * 0.48) * explode;
      exDy = (cy - 680) * 0.26 * explode;
    }

    // === 1. LOWER BODY / LEGS / SHOES (Grounded stance with subtle weight shift) ===
    if (role === 'body_lower' || role === 'foot_anchor') {
      for (let i = 0; i < nVerts; i++) {
        const bx = base[i * 2];
        const by = base[i * 2 + 1];
        const tHip = clamp((1320 - by) / 560, 0, 1);
        const shiftX = params.BodyAngleX * 0.45 * tHip * tHip;
        out[i * 2] = bx + shiftX + exDx;
        out[i * 2 + 1] = by + exDy;
      }
      continue;
    }

    // === 2. UNIFIED BODY & HIGH-DENSITY 16x36 NECK FK ===
    if (id === 'torso_hoodie_inner' || id === 'hood_collar_front') {
      for (let i = 0; i < nVerts; i++) {
        const [x, y] = evalBodyPoint(base[i * 2], base[i * 2 + 1], anchors, params, phys);
        out[i * 2] = x + exDx;
        out[i * 2 + 1] = y + exDy;
      }
      continue;
    }
    if (id === 'neck_skin' || id === 'neck_shadow') {
      // Unbreakable continuous Hermite bridge:
      //  - At collar bottom (y >= 388, s=0): 100% locked to evalBodyPoint (matches hoodie/collar!)
      //  - At upper neck tucked inside chin (y <= 324, s=1): 100% locked to transformHeadPoint(z=0.18) (matches face_base!)
      // Guarantees ZERO neck-head or neck-collar detachment under ANY head shake or tilt!
      const isShadow = id === 'neck_shadow';
      for (let i = 0; i < nVerts; i++) {
        const bx0 = base[i * 2];
        const by0 = base[i * 2 + 1];
        const [bodyX, bodyY] = evalBodyPoint(bx0, by0, anchors, params, phys);
        const [headX, headY] = transformHeadPoint(bx0, by0, anchors, fk, params, 0.18);
        // Collarbone/V-neck base (y >= 374, s=0) stays 100% locked to torso (evalBodyPoint) with ZERO shift,
        // while the true cylindrical neck (y = 332..374) bends smoothly into the head (s=1)!
        const u = clamp((374 - by0) / (374 - 332), 0, 1);
        const s = u * u * (3 - 2 * u);
        let nx = bodyX + (headX - bodyX) * s;
        let ny = bodyY + (headY - bodyY) * s;
        if (isShadow) {
          nx += params.AngleX * 0.12;
          ny += params.AngleY * 0.14;
        }
        out[i * 2] = nx + exDx;
        out[i * 2 + 1] = ny + exDy;
      }
      continue;
    }

    // === 3. JACKET FLAPS & PLEATED SKIRT (4x4 Bézier Cloth Sway + Flare) ===
    if (id === 'skirt_pleated') {
      fillSWaveSurface(phys.skirt, phys.skirt * 1.25, 22, Math.abs(phys.skirt) * 14 + 4);
      for (let i = 0; i < nVerts; i++) {
        const [bx, by] = evalBodyPoint(base[i * 2], base[i * 2 + 1], anchors, params, phys);
        const [fdx, fdy] = evalBezierSurface4x4(_cpX, _cpY, uv[i * 2], uv[i * 2 + 1]);
        out[i * 2] = bx + fdx + exDx;
        out[i * 2 + 1] = by + fdy + exDy;
      }
      continue;
    }
    if (id === 'jacket_flap_R' || id === 'jacket_flap_L') {
      const sideSign = id === 'jacket_flap_R' ? -1 : 1;
      const breath = (params.Breath * 0.45 + phys.breathWave * 0.55 - 0.5) * 2;
      fillSWaveSurface(phys.skirt * 0.55 + sideSign * breath * 0.14, phys.cords * 0.45, 11, 0);
      for (let i = 0; i < nVerts; i++) {
        const [bx, by] = evalBodyPoint(base[i * 2], base[i * 2 + 1], anchors, params, phys);
        const [fdx, fdy] = evalBezierSurface4x4(_cpX, _cpY, uv[i * 2], uv[i * 2 + 1]);
        out[i * 2] = bx + fdx + params.BodyAngleX * 0.25 + exDx;
        out[i * 2 + 1] = by + fdy + exDy;
      }
      continue;
    }
    if (id === 'drawstring_R' || id === 'drawstring_L' || id === 'hem_tag_R') {
      const phaseAdd = id === 'drawstring_L' ? Math.sin(phys.time * 2.6 + 0.6) * 0.15 : 0;
      fillSWaveSurface(phys.cords + phaseAdd, (phys.cords + phaseAdd) * 1.35, 14, 0);
      for (let i = 0; i < nVerts; i++) {
        const [bx, by] = evalBodyPoint(base[i * 2], base[i * 2 + 1], anchors, params, phys);
        const [fdx, fdy] = evalBezierSurface4x4(_cpX, _cpY, uv[i * 2], uv[i * 2 + 1]);
        out[i * 2] = bx + fdx + exDx;
        out[i * 2 + 1] = by + fdy + exDy;
      }
      continue;
    }

    // === 4. ARTICULATED SHOULDER -> ELBOW -> WRIST -> PLUSHIE FK ===
    if (role === 'upper_arm_R') {
      for (let i = 0; i < nVerts; i++) {
        const lx = base[i * 2] - anchors.shoulderR.x;
        const ly = base[i * 2 + 1] - anchors.shoulderR.y;
        const [rx, ry] = rotatePoint(fk.shR.x + lx, fk.shR.y + ly, fk.shR.x, fk.shR.y, fk.shRadR);
        out[i * 2] = rx + exDx; out[i * 2 + 1] = ry + exDy;
      }
      continue;
    }
    if (role === 'forearm_R') {
      for (let i = 0; i < nVerts; i++) {
        const lx = base[i * 2] - anchors.elbowR.x;
        const ly = base[i * 2 + 1] - anchors.elbowR.y;
        const [rx, ry] = rotatePoint(fk.elR.x + lx, fk.elR.y + ly, fk.elR.x, fk.elR.y, fk.elWorldRadR);
        out[i * 2] = rx + exDx; out[i * 2 + 1] = ry + exDy;
      }
      continue;
    }
    if (role === 'cuff_R' || role === 'hand_R') {
      const rad = role === 'hand_R' ? fk.wrWorldRadR : fk.elWorldRadR;
      for (let i = 0; i < nVerts; i++) {
        const lx = base[i * 2] - anchors.wristR.x;
        const ly = base[i * 2 + 1] - anchors.wristR.y;
        const [rx, ry] = rotatePoint(fk.wrR.x + lx, fk.wrR.y + ly, fk.wrR.x, fk.wrR.y, rad);
        out[i * 2] = rx + exDx; out[i * 2 + 1] = ry + exDy;
      }
      continue;
    }
    if (id === 'plushie_mitu') {
      // Gentle constrained pendulum swing so Mitu stays naturally tucked beside the hand without hitting skirt
      const pRot = clamp(phys.plushie * 0.14 + fk.wrWorldRadR * 0.25, -0.22, 0.22);
      for (let i = 0; i < nVerts; i++) {
        const lx = base[i * 2] - anchors.plushieAnchor.x;
        const ly = base[i * 2 + 1] - anchors.plushieAnchor.y;
        const [rx, ry] = rotatePoint(fk.plushPivot.x + lx, fk.plushPivot.y + ly, fk.plushPivot.x, fk.plushPivot.y, pRot);
        out[i * 2] = rx + exDx; out[i * 2 + 1] = ry + exDy;
      }
      continue;
    }
    if (role === 'upper_arm_L') {
      for (let i = 0; i < nVerts; i++) {
        const lx = base[i * 2] - anchors.shoulderL.x;
        const ly = base[i * 2 + 1] - anchors.shoulderL.y;
        const [rx, ry] = rotatePoint(fk.shL.x + lx, fk.shL.y + ly, fk.shL.x, fk.shL.y, fk.shRadL);
        out[i * 2] = rx + exDx; out[i * 2 + 1] = ry + exDy;
      }
      continue;
    }
    if (role === 'forearm_L') {
      for (let i = 0; i < nVerts; i++) {
        const lx = base[i * 2] - anchors.elbowL.x;
        const ly = base[i * 2 + 1] - anchors.elbowL.y;
        const [rx, ry] = rotatePoint(fk.elL.x + lx, fk.elL.y + ly, fk.elL.x, fk.elL.y, fk.elWorldRadL);
        out[i * 2] = rx + exDx; out[i * 2 + 1] = ry + exDy;
      }
      continue;
    }
    if (role === 'cuff_L' || role === 'hand_L') {
      const rad = role === 'hand_L' ? fk.wrWorldRadL : fk.elWorldRadL;
      for (let i = 0; i < nVerts; i++) {
        const lx = base[i * 2] - anchors.wristL.x;
        const ly = base[i * 2 + 1] - anchors.wristL.y;
        const [rx, ry] = rotatePoint(fk.wrL.x + lx, fk.wrL.y + ly, fk.wrL.x, fk.wrL.y, rad);
        out[i * 2] = rx + exDx; out[i * 2 + 1] = ry + exDy;
      }
      continue;
    }

    // === 4B. MODULAR GESTURE ARM & HAND KITS (Restrained Anatomical Shoulder -> Inside-Cuff Wrist FK — ZERO Cuff Gap!) ===
    if (role.startsWith('gesture_')) {
      const isL = id.includes('_L_');
      const baseSh = isL ? anchors.shoulderL : anchors.shoulderR;
      const liveSh = isL ? fk.shL : fk.shR;
      const isHand = role.startsWith('gesture_hand_');

      let armDeg = params.BodyAngleZ * 0.32;
      let handDeg = 0;
      let baseWr: Point2D = isL ? anchors.wristL : anchors.wristR;

      if (id.includes('_wave')) {
        baseWr = anchors.waveLWrist ?? { x: 784.2, y: 203.6 };
        armDeg += clamp(params.ShoulderL, -10, 8) * 0.22 + Math.sin(phys.time * 3.1) * 1.4;
        armDeg = clamp(armDeg, -4.0, 4.0);
        handDeg = clamp(params.WristL * 0.30 + Math.sin(phys.time * 4.2 - 0.5) * 4.0, -5.2, 5.2);
      } else if (id.includes('_peace')) {
        baseWr = anchors.peaceRWrist ?? { x: 286.0, y: 418.9 };
        armDeg += clamp(params.ShoulderR, -6, 10) * 0.22 + Math.sin(phys.time * 2.3) * 1.1;
        armDeg = clamp(armDeg, -3.5, 3.5);
        handDeg = clamp(params.WristR * 0.28 + Math.sin(phys.time * 2.3 - 0.4) * 2.6, -3.8, 3.8);
      } else if (id.includes('_thumbsup')) {
        baseWr = anchors.thumbsupRWrist ?? { x: 230.1, y: 478.0 };
        armDeg += clamp(params.ShoulderR, -6, 10) * 0.22 + Math.sin(phys.time * 2.4) * 1.1;
        armDeg = clamp(armDeg, -3.2, 3.2);
        handDeg = clamp(params.WristR * 0.26 + Math.sin(phys.time * 2.4 - 0.35) * 2.4, -3.6, 3.6);
      } else if (id.includes('_point')) {
        baseWr = anchors.pointLWrist ?? { x: 695.0, y: 414.0 };
        armDeg += clamp(params.ShoulderL, -10, 8) * 0.20 + Math.sin(phys.time * 2.0) * 1.0;
        armDeg = clamp(armDeg, -3.0, 3.0);
        handDeg = clamp(params.WristL * 0.25 + Math.sin(phys.time * 2.0 - 0.3) * 2.2, -3.4, 3.4);
      }

      const armRad = armDeg * DEG;
      if (!isHand) {
        for (let i = 0; i < nVerts; i++) {
          const lx = base[i * 2] - baseSh.x;
          const ly = base[i * 2 + 1] - baseSh.y;
          const [rx, ry] = rotatePoint(liveSh.x + lx, liveSh.y + ly, liveSh.x, liveSh.y, armRad);
          out[i * 2] = rx + exDx; out[i * 2 + 1] = ry + exDy;
        }
      } else {
        const [liveWrX, liveWrY] = rotatePoint(
          liveSh.x + (baseWr.x - baseSh.x),
          liveSh.y + (baseWr.y - baseSh.y),
          liveSh.x, liveSh.y, armRad,
        );
        const handWorldRad = armRad + handDeg * DEG;
        for (let i = 0; i < nVerts; i++) {
          const lx = base[i * 2] - baseWr.x;
          const ly = base[i * 2 + 1] - baseWr.y;
          const [rx, ry] = rotatePoint(liveWrX + lx, liveWrY + ly, liveWrX, liveWrY, handWorldRad);
          out[i * 2] = rx + exDx; out[i * 2 + 1] = ry + exDy;
        }
      }
      continue;
    }

    // === 5. COHESIVE ZERO-GHOST / ZERO-BROKEN-TAIL 4-BONE ROTATIONAL SPINE TWIN-TAILS ===
    // Uses the 100% unbroken original artist twin-tail silhouette (`01_twintails`) on an 18x34 ArtMesh
    // plus a subtle recessed inner 3D shadow volume (`twintail_back`, eroded 4px & max 1.8° soft lag),
    // driven by weighty critically-damped 4-bone rotational kinematics + continuous C² outer-edge micro-flutter:
    //   -> ZERO severed ends (0断尾), ZERO ghosting (0重影), ZERO 180Hz mouse flailing!
    if (id.startsWith('twintail_')) {
      const isR = id.includes('_R_');
      const isBack = id.endsWith('_back');
      const spine = isR ? TT_SPINE_R : TT_SPINE_L;
      const m = isR ? phys.ttRMain : phys.ttLMain;

      const outwardSign = isR ? 1 : -1;
      const lift0 = outwardSign * phys.ttSpread * 5.2;
      const lift1 = outwardSign * phys.ttSpread * 2.2;
      const rollComp = fk.headRollRad * 0.42;

      // Balanced physically grounded angle clamps (total tip arc ~10-18° normal mouse, ~28-36° strong wind!)
      let d0 = clamp(-m[0] + lift0, -16, 16);
      let d1 = clamp(-m[1] + lift1, -13, 13);
      let d2 = clamp(-m[2], -12, 12);
      let d3 = clamp(-m[3], -12, 12);

      // Subtle recessed 3D shadow volume lags main by at most ~10% (<= 1.8°) — adds 3D thickness, ZERO ghosting!
      if (isBack) {
        d0 *= 0.92;
        d1 *= 0.90;
        d2 *= 0.88;
        d3 *= 0.86;
      }

      const a0 = d0 * DEG + rollComp;
      const a1 = a0 + d1 * DEG;
      const a2 = a1 + d2 * DEG;
      const a3 = a2 + d3 * DEG;
      _ttCos[0] = Math.cos(a0); _ttSin[0] = Math.sin(a0);
      _ttCos[1] = Math.cos(a1); _ttSin[1] = Math.sin(a1);
      _ttCos[2] = Math.cos(a2); _ttSin[2] = Math.sin(a2);
      _ttCos[3] = Math.cos(a3); _ttSin[3] = Math.sin(a3);

      const zDepth = isBack ? -0.32 : -0.29;
      const [q0x, q0y] = transformHeadPoint(spine[0][0], spine[0][1], anchors, fk, params, zDepth);
      _ttQX[0] = q0x;
      _ttQY[0] = q0y;
      const bounceStep = phys.ttBounceY * 1.6;
      for (let k = 0; k < 4; k++) {
        const vx = (spine[k + 1][0] - spine[k][0]) * fk.cosYaw;
        const vy = spine[k + 1][1] - spine[k][1] + bounceStep * (k === 0 ? 0.20 : 0.55);
        _ttQX[k + 1] = _ttQX[k] + vx * _ttCos[k] - vy * _ttSin[k];
        _ttQY[k + 1] = _ttQY[k] + vx * _ttSin[k] + vy * _ttCos[k];
      }

      const sy0 = spine[0][1];
      const sy1 = spine[1][1];
      const sy2 = spine[2][1];
      const sy3 = spine[3][1];
      const sy4 = spine[4][1];
      const inv2Sig2 = 1 / (2 * 0.78 * 0.78);
      const wavePhase = isR ? 0 : 1.3;

      for (let i = 0; i < nVerts; i++) {
        const bx = base[i * 2];
        const by = base[i * 2 + 1];
        let s = 0;
        let spineX = spine[0][0];
        if (by <= sy0) {
          s = 0;
          spineX = spine[0][0];
        } else if (by <= sy1) {
          const tSeg = (by - sy0) / (sy1 - sy0);
          s = tSeg;
          spineX = spine[0][0] + (spine[1][0] - spine[0][0]) * tSeg;
        } else if (by <= sy2) {
          const tSeg = (by - sy1) / (sy2 - sy1);
          s = 1 + tSeg;
          spineX = spine[1][0] + (spine[2][0] - spine[1][0]) * tSeg;
        } else if (by <= sy3) {
          const tSeg = (by - sy2) / (sy3 - sy2);
          s = 2 + tSeg;
          spineX = spine[2][0] + (spine[3][0] - spine[2][0]) * tSeg;
        } else if (by <= sy4) {
          const tSeg = (by - sy3) / (sy4 - sy3);
          s = 3 + tSeg;
          spineX = spine[3][0] + (spine[4][0] - spine[3][0]) * tSeg;
        } else {
          s = 3.6;
          spineX = spine[4][0];
        }

        let w0 = Math.exp(-(s - 0.30) * (s - 0.30) * inv2Sig2);
        const w1 = Math.exp(-(s - 1.30) * (s - 1.30) * inv2Sig2);
        const w2 = Math.exp(-(s - 2.30) * (s - 2.30) * inv2Sig2);
        const w3 = Math.exp(-(s - 3.35) * (s - 3.35) * inv2Sig2);
        if (s < 0.25) w0 += ((0.25 - s) / 0.25) * 4.0;
        const invSum = 1 / (w0 + w1 + w2 + w3);

        let nx = 0;
        let ny = 0;
        {
          const dx = (bx - spine[0][0]) * fk.cosYaw;
          const dy = by - spine[0][1];
          const wk = w0 * invSum;
          nx += wk * (_ttQX[0] + dx * _ttCos[0] - dy * _ttSin[0]);
          ny += wk * (_ttQY[0] + dx * _ttSin[0] + dy * _ttCos[0]);
        }
        {
          const dx = (bx - spine[1][0]) * fk.cosYaw;
          const dy = by - spine[1][1];
          const wk = w1 * invSum;
          nx += wk * (_ttQX[1] + dx * _ttCos[1] - dy * _ttSin[1]);
          ny += wk * (_ttQY[1] + dx * _ttSin[1] + dy * _ttCos[1]);
        }
        {
          const dx = (bx - spine[2][0]) * fk.cosYaw;
          const dy = by - spine[2][1];
          const wk = w2 * invSum;
          nx += wk * (_ttQX[2] + dx * _ttCos[2] - dy * _ttSin[2]);
          ny += wk * (_ttQY[2] + dx * _ttSin[2] + dy * _ttCos[2]);
        }
        {
          const dx = (bx - spine[3][0]) * fk.cosYaw;
          const dy = by - spine[3][1];
          const wk = w3 * invSum;
          nx += wk * (_ttQX[3] + dx * _ttCos[3] - dy * _ttSin[3]);
          ny += wk * (_ttQY[3] + dx * _ttSin[3] + dy * _ttCos[3]);
        }

        // Continuous C² outer-edge wispy micro-flutter: outer arching wisps breathe ~2-4px more airily
        // than the heavy core WHILE staying 100% seamlessly welded (ZERO severed ends, ZERO ghosting!)
        if (!isBack && s > 0.35) {
          const edgeRatio = clamp((Math.abs(bx - spineX) - 24) / 70, 0, 1);
          const rootRamp = clamp((s - 0.35) / 0.9, 0, 1);
          const flutter = Math.sin(phys.time * 2.4 - s * 1.45 + wavePhase) * (1.8 + 2.8 * phys.ttSpread);
          nx += flutter * edgeRatio * edgeRatio * rootRamp;
        }

        out[i * 2] = nx + exDx;
        out[i * 2 + 1] = ny + exDy;
      }
      continue;
    }

    // === 6. HOOD (Welded Back-Collar -> Head Stitch!), SHORT-BOB BACK HAIR, RIBBONS, BUNNY EARS & AHOGE ===
    if (id === 'hood_back_inner') {
      // Entire inpainted back collar & shoulder rim (y >= 340, s=0) stays 100% rigidly welded to evalBodyPoint
      // (matching torso_hoodie_inner & hood_collar_front as one unbroken 3D collar ring around the neck!),
      // while the upper hood dome (y <= 220, s=1) follows the head organically!
      for (let i = 0; i < nVerts; i++) {
        const bx0 = base[i * 2];
        const by0 = base[i * 2 + 1];
        const [bodyX, bodyY] = evalBodyPoint(bx0, by0, anchors, params, phys);
        const [headX, headY] = transformHeadPoint(bx0, by0, anchors, fk, params, -0.20);
        const u = clamp((340 - by0) / (340 - 220), 0, 1);
        const s = u * u * (3 - 2 * u);
        out[i * 2] = bodyX + (headX - bodyX) * s + exDx;
        out[i * 2 + 1] = bodyY + (headY - bodyY) * s + exDy;
      }
      continue;
    }
    if (id === 'back_hair') {
      // Cohesive short-bob nape bounce harmonized with bangsSide & skull z=-0.06 (ZERO opposing ghost-tip drift!)
      const bobSw = phys.backHair[0] * 0.55 + phys.bangsSide * 0.45;
      fillSWaveSurface(bobSw, phys.backHair[1] * 0.65, 5.5, 1.0);
      for (let i = 0; i < nVerts; i++) {
        const [hx, hy] = transformHeadPoint(base[i * 2], base[i * 2 + 1], anchors, fk, params, -0.06);
        const [fdx, fdy] = evalBezierSurface4x4(_cpX, _cpY, uv[i * 2], uv[i * 2 + 1]);
        out[i * 2] = hx + fdx + exDx; out[i * 2 + 1] = hy + fdy + exDy;
      }
      continue;
    }
    if (id === 'ribbon_R' || id === 'ribbon_L') {
      const ch = id === 'ribbon_R' ? phys.ribbonR : phys.ribbonL;
      fillSWaveSurface(ch[0], ch[1], 24, 2);
      for (let i = 0; i < nVerts; i++) {
        const [hx, hy] = transformHeadPoint(base[i * 2], base[i * 2 + 1], anchors, fk, params, -0.20);
        const [fdx, fdy] = evalBezierSurface4x4(_cpX, _cpY, uv[i * 2], uv[i * 2 + 1]);
        out[i * 2] = hx + fdx + exDx; out[i * 2 + 1] = hy + fdy + exDy;
      }
      continue;
    }
    if (id === 'bunny_ear_R' || id === 'bunny_ear_L') {
      const sw = id === 'bunny_ear_R' ? phys.earR : phys.earL;
      fillTipSpringSurface(sw, 26, 6);
      for (let i = 0; i < nVerts; i++) {
        const [hx, hy] = transformHeadPoint(base[i * 2], base[i * 2 + 1], anchors, fk, params, -0.14);
        const [fdx, fdy] = evalBezierSurface4x4(_cpX, _cpY, uv[i * 2], uv[i * 2 + 1]);
        out[i * 2] = hx + fdx + exDx; out[i * 2 + 1] = hy + fdy + exDy;
      }
      continue;
    }
    if (id === 'ahoge') {
      fillTipSpringSurface(phys.ahoge, 34, 8);
      for (let i = 0; i < nVerts; i++) {
        const [hx, hy] = transformHeadPoint(base[i * 2], base[i * 2 + 1], anchors, fk, params, 0.28);
        const [fdx, fdy] = evalBezierSurface4x4(_cpX, _cpY, uv[i * 2], uv[i * 2 + 1]);
        out[i * 2] = hx + fdx + exDx; out[i * 2 + 1] = hy + fdy + exDy;
      }
      continue;
    }

    // === 7. FACE BASE & CHEEK BLUSH (Co-planar z=0.18 + 4x4 Cubic Bézier Cheek Puff) ===
    if (id === 'face_base' || id === 'cheek_blush') {
      const puff = params.CheekPuff;
      for (let r = 0; r < 4; r++) {
        for (let c = 0; c < 4; c++) {
          const idx = r * 4 + c;
          const isCheekRow = r === 2 ? 1.0 : r === 3 ? 0.45 : 0;
          const side = c === 0 ? -1 : c === 3 ? 1 : c === 1 ? -0.25 : 0.25;
          // Pure cheek puff expansion & gentle jaw drop (no mismatched chin shear against neck_skin!)
          _cpX[idx] = side * puff * 10.5 * isCheekRow;
          _cpY[idx] = (r === 2 ? puff * 2.5 : 0) + (r === 3 ? params.MouthOpenY * 2.8 : 0);
        }
      }
      const zD = 0.18;
      for (let i = 0; i < nVerts; i++) {
        const [fdx, fdy] = evalBezierSurface4x4(_cpX, _cpY, uv[i * 2], uv[i * 2 + 1]);
        const [hx, hy] = transformHeadPoint(base[i * 2] + fdx, base[i * 2 + 1] + fdy, anchors, fk, params, zD);
        out[i * 2] = hx + exDx; out[i * 2 + 1] = hy + exDy;
      }
      continue;
    }

    // === 8. CRISP 2.5D NOSE PARALLAX (z=0.42) ===
    if (id === 'nose') {
      for (let i = 0; i < nVerts; i++) {
        const [hx, hy] = transformHeadPoint(base[i * 2], base[i * 2 + 1], anchors, fk, params, 0.42);
        out[i * 2] = hx + exDx; out[i * 2 + 1] = hy + exDy;
      }
      continue;
    }

    // === 9. 9-LAYER JELLY EYES (BOTH SIDES — Tight z=0.24 Cohesion + Controlled Gaze + Natural Closed Lids) ===
    if (id.startsWith('eye_R_') || id.startsWith('eye_L_')) {
      const isR = id.startsWith('eye_R_');
      const eyeOpen = isR ? fk.effEyeROpen : fk.effEyeLOpen;
      const eyeSmile = isR ? params.EyeRSmile : params.EyeLSmile;
      const ec = isR ? anchors.eyeRCenter : anchors.eyeLCenter;
      const sub = id.slice(6); // sclera, iris, highlight_sub, highlight_main, starry, lashes_lower, lashes_upper, crease, closed

      const gazeX = params.EyeBallX * 6.2;
      const gazeY = params.EyeBallY * 3.0;
      const closeT = clamp(1 - eyeOpen, 0, 1);
      const smileLift = eyeSmile * -3.6;

      for (let i = 0; i < nVerts; i++) {
        let vx = base[i * 2];
        let vy = base[i * 2 + 1];
        const u = uv[i * 2];
        const v = uv[i * 2 + 1];

        if (sub === 'sclera') {
          // Squeeze aperture vertically toward lower-mid eye line during blink + arch bottom on smile
          const pivotY = ec.y + 4;
          const scaleY = clamp(0.14 + 0.86 * eyeOpen, 0.14, 1.12);
          vy = pivotY + (vy - pivotY) * scaleY;
          if (v > 0.55) {
            const arch = Math.sin(u * Math.PI);
            vy += smileLift * arch * ((v - 0.55) / 0.45);
          }
        } else if (sub === 'iris') {
          vx += gazeX;
          vy += gazeY + (1 - eyeOpen) * 1.5;
        } else if (sub === 'highlight_sub') {
          vx += gazeX * 1.05 + phys.eyeJellyX * 2.2;
          vy += gazeY * 1.05 + phys.eyeJellyY * 1.8;
        } else if (sub === 'highlight_main') {
          vx += gazeX * 1.08 + phys.eyeJellyX * 2.6;
          vy += gazeY * 1.08 + phys.eyeJellyY * 2.2;
        } else if (sub === 'starry') {
          vx += gazeX * 1.02 + phys.eyeJellyX * 1.6;
          vy += gazeY * 1.02 + phys.eyeJellyY * 1.4;
        } else if (sub === 'lashes_lower') {
          // Smooth upward arch on smile/squint
          const arch = Math.sin(u * Math.PI);
          vy += smileLift * arch - closeT * 2.2 * arch;
        } else if (sub === 'lashes_upper') {
          // 1D Cubic Bézier blink fold + outer wing micro-wiggle!
          const wingU = isR ? (1 - u) : u; // 1 at outer eyelash wing!
          const dropCenter = closeT * (p.bounds.h * 0.58 + 7.5);
          const dropOuter = dropCenter * 0.72 + phys.lashWiggle * 4.5 * wingU * wingU;
          const bDrop = evalBezierCurve1D(
            isR ? dropOuter : dropCenter * 0.65,
            dropCenter * 1.08,
            dropCenter * 1.08,
            isR ? dropCenter * 0.65 : dropOuter,
            u,
          );
          vy += bDrop;
        } else if (sub === 'crease') {
          const arch = Math.sin(u * Math.PI);
          vy += closeT * 10.5 * (0.65 + 0.35 * arch);
        } else if (sub === 'closed') {
          // Keep closed lash naturally nestled at mid-lower lid (subtle arch only, never floats up!)
          const arch = Math.sin(u * Math.PI);
          vy += eyeSmile * -1.4 * arch;
        }

        const [hx, hy] = transformHeadPoint(vx, vy, anchors, fk, params, 0.24);
        out[i * 2] = hx + exDx;
        out[i * 2 + 1] = hy + exDy;
      }
      continue;
    }

    // === 10. 1D CUBIC BÉZIER EYEBROWS (Y, Angle, Form + 透眉 Pass, z=0.28) ===
    if (id === 'brow_R' || id === 'brow_L') {
      const isR = id === 'brow_R';
      const bY = isR ? params.BrowRY : params.BrowLY;
      const bAng = isR ? params.BrowRAngle : params.BrowLAngle;
      const bForm = isR ? params.BrowRForm : params.BrowLForm;
      const blinkDrop = (1 - (isR ? fk.effEyeROpen : fk.effEyeLOpen)) * 2.6;

      for (let i = 0; i < nVerts; i++) {
        const u = uv[i * 2];
        const innerToOuter = isR ? (1 - u) : u; // 0=inner nose side, 1=outer temple
        // 4-point 1D Cubic Bézier shaping for authentic anime brows!
        const p0 = -bY * 9.5 + bAng * 5.2 + bForm * 3.0;
        const p1 = -bY * 9.5 + bAng * 1.2 - bForm * 4.2;
        const p2 = -bY * 9.5 - bAng * 2.2 - bForm * 3.5;
        const p3 = -bY * 9.5 - bAng * 5.6 + bForm * 2.2;
        const dy = evalBezierCurve1D(p0, p1, p2, p3, innerToOuter) + blinkDrop;

        const [hx, hy] = transformHeadPoint(base[i * 2], base[i * 2 + 1] + dy, anchors, fk, params, 0.28);
        out[i * 2] = hx + exDx;
        out[i * 2 + 1] = hy + exDy;
      }
      continue;
    }

    // === 11. FULL 15-LAYER AIUEO + EXPRESSION MOUTH (z=0.26) ===
    if (id.startsWith('mouth_')) {
      const mc = anchors.mouthCenter;
      const openStretchY = (id.startsWith('mouth_A') || id.startsWith('mouth_E')) ? fk.mouthOpenScale : 1.0;
      const widthX = 1 + params.MouthForm * 0.08;
      for (let i = 0; i < nVerts; i++) {
        let vx = mc.x + (base[i * 2] - mc.x) * widthX;
        let vy = (mc.y - 4) + (base[i * 2 + 1] - (mc.y - 4)) * openStretchY;
        // Gentle corner lift on positive MouthForm
        const corner = Math.abs(uv[i * 2] - 0.5) * 2;
        vy -= params.MouthForm * 2.2 * corner * corner;
        const [hx, hy] = transformHeadPoint(vx, vy, anchors, fk, params, 0.26);
        out[i * 2] = hx + exDx;
        out[i * 2 + 1] = hy + exDy;
      }
      continue;
    }

    // === 12. UNIFIED COHESIVE SIDE HAIR & 4-CLUSTER FRONT BANGS (Exact Same z=0.28 + Exact Shared 4x4 Bézier Curve!) ===
    if (id === 'hair_side_R' || id === 'hair_side_L') {
      const phaseAdd = id === 'hair_side_L' ? Math.sin(phys.time * 1.9 + 0.6) * 0.06 : 0;
      // Upper cheek section (y=175..305) evaluates the EXACT SAME 4x4 Bézier S-wave surface as hair_bangs_R/L,
      // guaranteeing 100.00% sub-pixel lockstep with the flared outer wings (ZERO separation!), then blends smoothly
      // into phys.sideHair on the free-hanging chest tails (y > 305)!
      fillSWaveSurface(phys.bangsSide, phys.bangsSide * 1.02, 5.8, 0, _cpBangsX, _cpBangsY);
      fillSWaveSurface(phys.sideHair[0] + phaseAdd, phys.sideHair[1] + phaseAdd, 9.5, 0.8, _cpX, _cpY);
      for (let i = 0; i < nVerts; i++) {
        const bx = base[i * 2];
        const by = base[i * 2 + 1];
        const u = uv[i * 2];
        const v = uv[i * 2 + 1];
        const vBangs = clamp((by - 175) / 130, 0, 1);
        const [bdx, bdy] = evalBezierSurface4x4(_cpBangsX, _cpBangsY, 0.5, vBangs);
        const tailBlend = clamp((by - 305) / 145, 0, 1);
        const [hx, hy] = transformHeadPoint(bx, by, anchors, fk, params, 0.28);
        const [fdx, fdy] = evalBezierSurface4x4(_cpX, _cpY, u, v);
        out[i * 2] = hx + bdx * (1 - tailBlend * 0.65) + fdx * tailBlend + exDx;
        out[i * 2 + 1] = hy + bdy * (1 - tailBlend * 0.65) + fdy * tailBlend + exDy;
      }
      continue;
    }
    if (id === 'hair_crown_base') {
      for (let i = 0; i < nVerts; i++) {
        const [hx, hy] = transformHeadPoint(base[i * 2], base[i * 2 + 1], anchors, fk, params, 0.28);
        out[i * 2] = hx + exDx; out[i * 2 + 1] = hy + exDy;
      }
      continue;
    }
    if (id === 'hair_bangs_center' || id === 'hair_bangs_R' || id === 'hair_bangs_L' || id === 'hair_clip_x') {
      const isCenter = id === 'hair_bangs_center';
      const sw = isCenter ? phys.bangsCenter : phys.bangsSide;
      // Shared exact z=0.28 and identical 4x4 Bézier curve (at u=0.5) with hair_side_R/L -> ZERO ghost separation!
      fillSWaveSurface(sw, sw * 1.02, isCenter ? 5.2 : 5.8, 0);
      for (let i = 0; i < nVerts; i++) {
        const bx = base[i * 2];
        const by = base[i * 2 + 1];
        const vBangs = clamp((by - 175) / 130, 0, 1);
        const [hx, hy] = transformHeadPoint(bx, by, anchors, fk, params, 0.28);
        if (id === 'hair_clip_x') {
          const [fdx, fdy] = evalBezierSurface4x4(_cpX, _cpY, 0.5, clamp((232 - 175) / 130, 0, 1));
          out[i * 2] = hx + fdx + exDx; out[i * 2 + 1] = hy + fdy + exDy;
        } else {
          const [fdx, fdy] = evalBezierSurface4x4(_cpX, _cpY, 0.5, vBangs);
          out[i * 2] = hx + fdx + exDx; out[i * 2 + 1] = hy + fdy + exDy;
        }
      }
      continue;
    }

    // Fallback default head transform
    for (let i = 0; i < nVerts; i++) {
      const [hx, hy] = transformHeadPoint(base[i * 2], base[i * 2 + 1], anchors, fk, params, 0.5);
      out[i * 2] = hx + exDx; out[i * 2 + 1] = hy + exDy;
    }
  }
}
