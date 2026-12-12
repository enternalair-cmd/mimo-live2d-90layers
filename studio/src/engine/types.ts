/** Canonical types for the 84-Layer Zero-SDK WebGL2 Live2D Engine. */

export interface Bounds {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Point2D {
  x: number;
  y: number;
}

export interface RigPartMeta {
  zIndex: number;
  id: string;
  name: string;
  group: string;
  visible: boolean;
  opacity: number;
  role: string;
  bounds: Bounds;
  pivot: Point2D; // normalized [0..1]
  opaquePixels: number;
  meshCols: number;
  meshRows: number;
  src: string;
}

export interface RigAnchors {
  bodyBase: Point2D;
  neckBase: Point2D;
  headPivot: Point2D;
  faceCenter: Point2D;
  eyeRCenter: Point2D;
  eyeLCenter: Point2D;
  mouthCenter: Point2D;
  shoulderR: Point2D;
  elbowR: Point2D;
  wristR: Point2D;
  plushieAnchor: Point2D;
  shoulderL: Point2D;
  elbowL: Point2D;
  wristL: Point2D;
  twintailRRoot: Point2D;
  twintailLRoot: Point2D;
  bangsRoot: Point2D;
  waveLWrist?: Point2D;
  peaceRWrist?: Point2D;
  thumbsupRWrist?: Point2D;
  pointLWrist?: Point2D;
}

export type RightArmPose = 'hold_mitu' | 'peace' | 'thumbsup';
export type LeftArmPose = 'relaxed' | 'wave' | 'point';

export interface RigDocument {
  character: string;
  canvas: { width: number; height: number };
  totalLayers: number;
  anchors: RigAnchors;
  parts: RigPartMeta[];
}

export type MouthViseme = 'closed' | 'A' | 'I' | 'U' | 'E' | 'O' | 'smile' | 'cat';

/** 35-channel Live2D parameter vector */
export interface RigParams {
  // Head & Face
  AngleX: number;       // -25..25 deg
  AngleY: number;       // -20..20 deg
  AngleZ: number;       // -18..18 deg
  CheekPuff: number;    // 0..1
  Blush: number;        // 0..1

  // Eyes (9-layer Jelly Eyes)
  EyeROpen: number;     // 0..1.15
  EyeLOpen: number;     // 0..1.15
  EyeRSmile: number;    // 0..1
  EyeLSmile: number;    // 0..1
  EyeBallX: number;     // -1..1
  EyeBallY: number;     // -1..1
  StarryEye: number;    // 0..1

  // Eyebrows (1D Bezier path)
  BrowRY: number;       // -1..1
  BrowLY: number;       // -1..1
  BrowRAngle: number;   // -1..1
  BrowLAngle: number;   // -1..1
  BrowRForm: number;    // -1..1
  BrowLForm: number;    // -1..1

  // Full AIUEO + VBridger Mouth
  MouthOpenY: number;   // 0..1
  MouthForm: number;    // -1..1 (frown -> smile)
  VowelA: number;       // 0..1
  VowelI: number;       // 0..1
  VowelU: number;       // 0..1
  VowelE: number;       // 0..1
  VowelO: number;       // 0..1
  MouthCat: number;     // 0..1

  // Body & Breath
  BodyAngleX: number;   // -12..12 deg
  BodyAngleY: number;   // -10..10 deg
  BodyAngleZ: number;   // -12..12 deg
  Breath: number;       // 0..1

  // MiMo-chan Articulated Shoulder -> Elbow -> Wrist FK (degrees)
  ShoulderL: number;    // -55..40
  ElbowL: number;       // -75..35
  WristL: number;       // -35..35
  ShoulderR: number;    // -40..45
  ElbowR: number;       // -35..65
  WristR: number;       // -35..35
}

export function createDefaultParams(): RigParams {
  return {
    AngleX: 0,
    AngleY: 0,
    AngleZ: 0,
    CheekPuff: 0,
    Blush: 0.62,

    EyeROpen: 1.0,
    EyeLOpen: 1.0,
    EyeRSmile: 0,
    EyeLSmile: 0,
    EyeBallX: 0,
    EyeBallY: 0,
    StarryEye: 0,

    BrowRY: 0,
    BrowLY: 0,
    BrowRAngle: 0,
    BrowLAngle: 0,
    BrowRForm: 0,
    BrowLForm: 0,

    MouthOpenY: 0,
    MouthForm: 0.15,
    VowelA: 0,
    VowelI: 0,
    VowelU: 0,
    VowelE: 0,
    VowelO: 0,
    MouthCat: 0,

    BodyAngleX: 0,
    BodyAngleY: 0,
    BodyAngleZ: 0,
    Breath: 0.5,

    ShoulderL: 0,
    ElbowL: 0,
    WristL: 0,
    ShoulderR: 0,
    ElbowR: 0,
    WristR: 0,
  };
}

export interface PhysicsSettings {
  enabled: boolean;
  gravityGain: number;     // 0..2
  windStrength: number;    // 0..1.5
  dampingScale: number;    // 0.5..2.0
  autoBlink: boolean;
  breathing: boolean;
}

export interface PhysicsOutputs {
  // Weighty Critically-Damped 4-Bone Rotational Spine Twin-Tails ([θ0, θ1, θ2, θ3] in degrees!)
  ttRMain: [number, number, number, number];
  ttLMain: [number, number, number, number];
  ttBounceY: number;   // Gentle vertical spring bounce on pitch/breath
  ttSpread: number;    // Smooth wind/turn outward lift [0..1.0]
  // 4-cluster Front bangs + side & back hair
  bangsCenter: number;
  bangsSide: number;
  sideHair: [number, number];
  backHair: [number, number];
  // Spring headgear & eye jelly
  ahoge: number;
  earR: number;
  earL: number;
  eyeJellyX: number;
  eyeJellyY: number;
  lashWiggle: number;
  // Cloth & props
  skirt: number;
  ribbonR: [number, number];
  ribbonL: [number, number];
  cords: number;
  plushie: number;
  // Auto timers
  blinkFactor: number; // 0..1 (1 = open, 0 = closed)
  breathWave: number;  // 0..1
  time: number;
}

export interface RenderFlags {
  wireframe: boolean;
  translucentBrows: boolean;  // 透眉 ~68% over bangs
  translucentLashes: boolean; // 透眼 ~28% over bangs
  bangsShadow: boolean;       // Dynamic forehead shadow u_mode==3
  explode: number;            // 0..1 radial layer inspection
  soloId: string | null;
  hiddenIds: Set<string>;
  rightArmPose: RightArmPose;
  leftArmPose: LeftArmPose;
  showPlushie: boolean;
}

export interface TrackingTelemetry {
  active: boolean;
  loading: boolean;
  faceDetected: boolean;
  privacyMode: boolean;
  micActive: boolean;
  micLevel: number;
  detectedVowel: MouthViseme;
  error: string | null;
}

export type ControlMode = 'cursor' | 'demo' | 'face' | 'mic' | 'manual';
