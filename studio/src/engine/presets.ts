/** Expression presets, AIUEO mouth helpers, and autonomous showcase choreography. */

import type { LeftArmPose, MouthViseme, RigParams, RightArmPose } from './types';

export interface ExpressionPreset {
  id: string;
  label: string;
  patch: Partial<RigParams>;
}

export interface HandActionPreset {
  id: string;
  label: string;
  rightArm: RightArmPose;
  leftArm: LeftArmPose;
  showPlushie: boolean;
  exprId?: string;
}

export const HAND_ACTION_PRESETS: HandActionPreset[] = [
  { id: 'default', label: '默认持兔', rightArm: 'hold_mitu', leftArm: 'relaxed', showPlushie: true, exprId: 'neutral' },
  { id: 'wave', label: '元气招手', rightArm: 'hold_mitu', leftArm: 'wave', showPlushie: true, exprId: 'cheerful' },
  { id: 'peace', label: '比耶卖萌', rightArm: 'peace', leftArm: 'relaxed', showPlushie: false, exprId: 'happy' },
  { id: 'thumbsup', label: '元气点赞', rightArm: 'thumbsup', leftArm: 'relaxed', showPlushie: false, exprId: 'cheerful' },
  { id: 'point', label: '俏皮戳脸', rightArm: 'hold_mitu', leftArm: 'point', showPlushie: true, exprId: 'cat' },
  { id: 'cheer', label: '双手欢呼', rightArm: 'peace', leftArm: 'wave', showPlushie: false, exprId: 'starry' },
];

export const EXPRESSION_PRESETS: ExpressionPreset[] = [
  {
    id: 'neutral',
    label: '默认中性',
    patch: {
      EyeROpen: 1.0, EyeLOpen: 1.0, EyeRSmile: 0, EyeLSmile: 0, StarryEye: 0,
      BrowRY: 0, BrowLY: 0, BrowRAngle: 0, BrowLAngle: 0, BrowRForm: 0, BrowLForm: 0,
      CheekPuff: 0, Blush: 0.62,
      MouthOpenY: 0, MouthForm: 0.15, VowelA: 0, VowelI: 0, VowelU: 0, VowelE: 0, VowelO: 0, MouthCat: 0,
      ShoulderL: 0, ElbowL: 0, WristL: 0, ShoulderR: 0, ElbowR: 0, WristR: 0,
    },
  },
  {
    id: 'happy',
    label: '开心微笑',
    patch: {
      EyeROpen: 0.88, EyeLOpen: 0.88, EyeRSmile: 0.72, EyeLSmile: 0.72, StarryEye: 0,
      BrowRY: 0.35, BrowLY: 0.35, BrowRAngle: -0.15, BrowLAngle: -0.15, BrowRForm: 0.45, BrowLForm: 0.45,
      CheekPuff: 0.12, Blush: 0.80,
      MouthOpenY: 0, MouthForm: 0.82, VowelA: 0, VowelI: 0, VowelU: 0, VowelE: 0, VowelO: 0, MouthCat: 0,
    },
  },
  {
    id: 'starry',
    label: '星星眼兴奋',
    patch: {
      EyeROpen: 1.12, EyeLOpen: 1.12, EyeRSmile: 0.25, EyeLSmile: 0.25, StarryEye: 1.0,
      BrowRY: 0.65, BrowLY: 0.65, BrowRAngle: -0.25, BrowLAngle: -0.25, BrowRForm: 0.65, BrowLForm: 0.65,
      CheekPuff: 0.10, Blush: 0.88,
      MouthOpenY: 0.92, MouthForm: 0.65, VowelA: 1.0, VowelI: 0, VowelU: 0, VowelE: 0, VowelO: 0, MouthCat: 0,
    },
  },
  {
    id: 'cat',
    label: '傲娇猫嘴',
    patch: {
      EyeROpen: 0.96, EyeLOpen: 0.96, EyeRSmile: 0.45, EyeLSmile: 0.45, StarryEye: 0.45,
      BrowRY: 0.2, BrowLY: 0.2, BrowRAngle: 0.2, BrowLAngle: 0.2, BrowRForm: 0.3, BrowLForm: 0.3,
      CheekPuff: 0.18, Blush: 0.82,
      MouthOpenY: 0, MouthForm: 0.35, VowelA: 0, VowelI: 0, VowelU: 0, VowelE: 0, VowelO: 0, MouthCat: 1.0,
    },
  },
  {
    id: 'shy',
    label: '害羞鼓脸',
    patch: {
      EyeROpen: 0.0, EyeLOpen: 0.0, EyeRSmile: 0.9, EyeLSmile: 0.9, StarryEye: 0,
      BrowRY: -0.25, BrowLY: -0.25, BrowRAngle: -0.55, BrowLAngle: -0.55, BrowRForm: 0.6, BrowLForm: 0.6,
      CheekPuff: 0.92, Blush: 1.0,
      MouthOpenY: 0.25, MouthForm: -0.45, VowelA: 0, VowelI: 0, VowelU: 0, VowelE: 0, VowelO: 0.9, MouthCat: 0,
    },
  },
  {
    id: 'cheerful',
    label: '元气露齿',
    patch: {
      EyeROpen: 0.96, EyeLOpen: 0.96, EyeRSmile: 0.52, EyeLSmile: 0.52, StarryEye: 0.65,
      BrowRY: 0.4, BrowLY: 0.4, BrowRAngle: -0.15, BrowLAngle: -0.15, BrowRForm: 0.4, BrowLForm: 0.4,
      CheekPuff: 0.08, Blush: 0.78,
      MouthOpenY: 0.52, MouthForm: 0.75, VowelA: 0, VowelI: 0.92, VowelU: 0, VowelE: 0, VowelO: 0, MouthCat: 0,
      ShoulderL: 0, ElbowL: 0, WristL: 0, ShoulderR: 0, ElbowR: 0, WristR: 0,
    },
  },
];

export const MOUTH_VISEME_BUTTONS: Array<{ id: MouthViseme; label: string; patch: Partial<RigParams> }> = [
  { id: 'closed', label: '闭', patch: { MouthOpenY: 0, MouthForm: 0.1, VowelA: 0, VowelI: 0, VowelU: 0, VowelE: 0, VowelO: 0, MouthCat: 0 } },
  { id: 'A', label: 'A', patch: { MouthOpenY: 0.92, MouthForm: 0.2, VowelA: 1, VowelI: 0, VowelU: 0, VowelE: 0, VowelO: 0, MouthCat: 0 } },
  { id: 'I', label: 'I', patch: { MouthOpenY: 0.45, MouthForm: 0.85, VowelA: 0, VowelI: 1, VowelU: 0, VowelE: 0, VowelO: 0, MouthCat: 0 } },
  { id: 'U', label: 'U', patch: { MouthOpenY: 0.35, MouthForm: -0.6, VowelA: 0, VowelI: 0, VowelU: 1, VowelE: 0, VowelO: 0, MouthCat: 0 } },
  { id: 'E', label: 'E', patch: { MouthOpenY: 0.72, MouthForm: 0.4, VowelA: 0, VowelI: 0, VowelU: 0, VowelE: 1, VowelO: 0, MouthCat: 0 } },
  { id: 'O', label: 'O', patch: { MouthOpenY: 0.68, MouthForm: -0.5, VowelA: 0, VowelI: 0, VowelU: 0, VowelE: 0, VowelO: 1, MouthCat: 0 } },
  { id: 'smile', label: '微笑', patch: { MouthOpenY: 0, MouthForm: 0.85, VowelA: 0, VowelI: 0, VowelU: 0, VowelE: 0, VowelO: 0, MouthCat: 0 } },
  { id: 'cat', label: ':3', patch: { MouthOpenY: 0, MouthForm: 0.3, VowelA: 0, VowelI: 0, VowelU: 0, VowelE: 0, VowelO: 0, MouthCat: 1 } },
];

/** Organic autonomous showcase demo animation (natural head limits & calm restrained arms!). */
export function evalDemoChoreography(t: number, out: RigParams): void {
  // Smooth figure-8 look-around clamped strictly within natural human ranges (|AngleX|<=18, |AngleY|<=12, |AngleZ|<=10)
  out.AngleX = Math.sin(t * 0.72) * 15 + Math.sin(t * 1.3) * 2.8;
  out.AngleY = Math.sin(t * 0.55 + 0.7) * 9.5;
  out.AngleZ = Math.sin(t * 0.65 - 0.5) * 8.0;
  out.BodyAngleX = Math.sin(t * 0.72 - 0.35) * 4.8;
  out.BodyAngleZ = Math.sin(t * 0.65 - 0.7) * 3.8;

  // Eye gaze leads the head turn naturally!
  out.EyeBallX = Math.sin(t * 0.72 + 0.38) * 0.72;
  out.EyeBallY = Math.sin(t * 0.55 + 1.0) * 0.50;

  // Calm natural breathing micro-sway only on arms (waving will be built as a dedicated separate action later!)
  out.ShoulderL = Math.sin(t * 1.1) * 1.8;
  out.ElbowL = Math.sin(t * 1.1 - 0.5) * 2.2;
  out.WristL = Math.sin(t * 1.1 - 0.9) * 2.0;
  out.ShoulderR = Math.sin(t * 1.0 + 0.4) * 1.6;
  out.ElbowR = Math.sin(t * 1.0 - 0.3) * 1.8;
  out.WristR = 0;

  // Periodic cheerful speech & smile
  const talkPhase = Math.sin(t * 0.38);
  if (talkPhase > 0.2) {
    const seq: MouthViseme[] = ['A', 'I', 'E', 'O', 'U', 'A', 'E'];
    const pick = seq[Math.floor(t * 4.8) % seq.length];
    out.VowelA = pick === 'A' ? 0.95 : 0;
    out.VowelI = pick === 'I' ? 0.95 : 0;
    out.VowelU = pick === 'U' ? 0.95 : 0;
    out.VowelE = pick === 'E' ? 0.95 : 0;
    out.VowelO = pick === 'O' ? 0.95 : 0;
    out.MouthOpenY = 0.65 + 0.25 * Math.sin(t * 14);
    out.MouthCat = 0;
    out.StarryEye = Math.max(0, Math.sin(t * 0.45)) * 0.55;
  } else {
    out.VowelA = out.VowelI = out.VowelU = out.VowelE = out.VowelO = 0;
    out.MouthOpenY = 0;
    out.MouthForm = 0.75;
    out.MouthCat = talkPhase < -0.5 ? 1 : 0;
    out.StarryEye = 0;
  }
}
