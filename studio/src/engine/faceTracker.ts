/**
 * 100% Local MediaPipe ARKit 52 Face Tracker + Privacy Wireframe Renderer
 * + Web Audio Real-Time Microphone AIUEO Lip-Sync Analyzer.
 *
 * Zero external CDN calls: loads WASM + `face_landmarker.task` directly from `./mediapipe/`.
 */

import { FaceLandmarker, FilesetResolver } from '@mediapipe/tasks-vision';
import { OneEuroFilter, clamp } from './bezierWarp';
import type { MouthViseme, RigParams, TrackingTelemetry } from './types';

// Facial contour landmark index loops for crisp Privacy Mode point-cloud wireframe
const CONTOUR_LOOPS: Array<{ pts: number[]; closed: boolean; color: string }> = [
  // Face oval
  {
    pts: [10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378, 400, 377, 152, 148, 176, 149, 150, 136, 172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109],
    closed: true,
    color: 'rgba(56, 239, 175, 0.72)',
  },
  // Right & Left eyes
  { pts: [33, 7, 163, 144, 145, 153, 154, 155, 133, 173, 157, 158, 159, 160, 161, 246], closed: true, color: '#38f8c4' },
  { pts: [362, 382, 381, 380, 374, 373, 390, 249, 263, 466, 388, 387, 386, 385, 384, 398], closed: true, color: '#38f8c4' },
  // Brows
  { pts: [70, 63, 105, 66, 107], closed: false, color: '#45d7ff' },
  { pts: [336, 296, 334, 293, 300], closed: false, color: '#45d7ff' },
  // Outer lips
  { pts: [61, 146, 91, 181, 84, 17, 314, 405, 321, 375, 291, 409, 270, 269, 267, 0, 37, 39, 40, 185], closed: true, color: '#ff9642' },
  // Nose bridge
  { pts: [168, 6, 197, 195, 5, 4], closed: false, color: 'rgba(130, 225, 255, 0.65)' },
];

export class LocalFaceAndMicTracker {
  private landmarker: FaceLandmarker | null = null;
  private videoEl: HTMLVideoElement | null = null;
  private overlayCanvas: HTMLCanvasElement | null = null;
  private stream: MediaStream | null = null;

  // Mic Web Audio lip-sync state
  private audioCtx: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private micStream: MediaStream | null = null;
  private freqBins: Uint8Array<ArrayBuffer> | null = null;
  private timeBins: Uint8Array<ArrayBuffer> | null = null;

  private filters = new Map<string, OneEuroFilter>();
  private calibration = { angleX: 0, angleY: 0, angleZ: 0 };
  private rawAngles = { angleX: 0, angleY: 0, angleZ: 0 };
  private lastVideoTime = -1;
  private smoothing = 0.48;

  public telemetry: TrackingTelemetry = {
    active: false,
    loading: false,
    faceDetected: false,
    privacyMode: true,
    micActive: false,
    micLevel: 0,
    detectedVowel: 'closed',
    error: null,
  };

  private filter(key: string, val: number, dt: number): number {
    let f = this.filters.get(key);
    if (!f) {
      f = new OneEuroFilter();
      f.setSmoothing(this.smoothing);
      this.filters.set(key, f);
    }
    return f.filter(val, dt);
  }

  setSmoothing(val: number): void {
    this.smoothing = clamp(val, 0, 1);
    for (const f of this.filters.values()) f.setSmoothing(this.smoothing);
  }

  setPrivacyMode(enabled: boolean): void {
    this.telemetry.privacyMode = enabled;
  }

  calibrateNeutral(): void {
    this.calibration = { ...this.rawAngles };
  }

  async startWebcam(videoEl: HTMLVideoElement, overlayCanvas: HTMLCanvasElement): Promise<void> {
    this.videoEl = videoEl;
    this.overlayCanvas = overlayCanvas;
    this.telemetry.loading = true;
    this.telemetry.error = null;

    try {
      if (!this.landmarker) {
        const vision = await FilesetResolver.forVisionTasks('./mediapipe');
        this.landmarker = await FaceLandmarker.createFromOptions(vision, {
          baseOptions: {
            modelAssetPath: './mediapipe/face_landmarker.task',
            delegate: 'GPU',
          },
          runningMode: 'VIDEO',
          numFaces: 1,
          outputFaceBlendshapes: true,
          outputFacialTransformationMatrixes: true,
        });
      }

      this.stream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: 'user' },
        audio: false,
      });
      videoEl.srcObject = this.stream;
      await videoEl.play();

      this.filters.clear();
      this.lastVideoTime = -1;
      this.telemetry.active = true;
      this.telemetry.loading = false;
      this.telemetry.faceDetected = false;
    } catch (err) {
      this.telemetry.loading = false;
      this.telemetry.active = false;
      this.telemetry.error = err instanceof Error ? err.message : '无法开启摄像头或初始化本地 MediaPipe';
      throw err;
    }
  }

  stopWebcam(): void {
    if (this.stream) {
      for (const tr of this.stream.getTracks()) tr.stop();
      this.stream = null;
    }
    if (this.videoEl) {
      this.videoEl.srcObject = null;
    }
    this.telemetry.active = false;
    this.telemetry.faceDetected = false;
    this.telemetry.loading = false;
  }

  async startMic(): Promise<void> {
    this.telemetry.error = null;
    try {
      this.micStream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
      this.audioCtx = new AudioContext();
      const src = this.audioCtx.createMediaStreamSource(this.micStream);
      this.analyser = this.audioCtx.createAnalyser();
      this.analyser.fftSize = 512;
      this.analyser.smoothingTimeConstant = 0.65;
      src.connect(this.analyser);
      this.freqBins = new Uint8Array(new ArrayBuffer(this.analyser.frequencyBinCount));
      this.timeBins = new Uint8Array(new ArrayBuffer(this.analyser.fftSize));
      this.telemetry.micActive = true;
    } catch (err) {
      this.telemetry.micActive = false;
      this.telemetry.error = err instanceof Error ? err.message : '无法访问麦克风';
      throw err;
    }
  }

  stopMic(): void {
    if (this.micStream) {
      for (const tr of this.micStream.getTracks()) tr.stop();
      this.micStream = null;
    }
    if (this.audioCtx) {
      void this.audioCtx.close();
      this.audioCtx = null;
    }
    this.analyser = null;
    this.telemetry.micActive = false;
    this.telemetry.micLevel = 0;
    this.telemetry.detectedVowel = 'closed';
  }

  /** Step webcam ARKit 52 inference & apply filtered values into target `RigParams`. */
  updateWebcam(outParams: RigParams, dt: number): boolean {
    if (!this.telemetry.active || !this.landmarker || !this.videoEl || this.videoEl.readyState < 2) {
      return false;
    }
    const videoTime = this.videoEl.currentTime;
    if (videoTime === this.lastVideoTime) return this.telemetry.faceDetected;
    this.lastVideoTime = videoTime;

    const res = this.landmarker.detectForVideo(this.videoEl, performance.now());
    const hasFace = Boolean(res.faceLandmarks && res.faceLandmarks.length > 0);
    this.telemetry.faceDetected = hasFace;

    // Draw Privacy Point-Cloud or subtle landmark overlay onto preview canvas
    if (this.overlayCanvas) {
      const cw = this.overlayCanvas.width;
      const ch = this.overlayCanvas.height;
      const ctx = this.overlayCanvas.getContext('2d');
      if (ctx) {
        ctx.clearRect(0, 0, cw, ch);
        if (this.telemetry.privacyMode) {
          const grad = ctx.createRadialGradient(cw * 0.5, ch * 0.45, 8, cw * 0.5, ch * 0.5, cw * 0.72);
          grad.addColorStop(0, '#162238');
          grad.addColorStop(1, '#0a101c');
          ctx.fillStyle = grad;
          ctx.fillRect(0, 0, cw, ch);
        }
        if (hasFace) {
          const lms = res.faceLandmarks[0];
          ctx.save();
          ctx.translate(cw, 0);
          ctx.scale(-1, 1); // mirrored webcam view
          ctx.lineWidth = 1.4;
          for (const loop of CONTOUR_LOOPS) {
            ctx.beginPath();
            ctx.strokeStyle = loop.color;
            loop.pts.forEach((idx, k) => {
              const pt = lms[idx];
              if (!pt) return;
              const px = pt.x * cw;
              const py = pt.y * ch;
              if (k === 0) ctx.moveTo(px, py);
              else ctx.lineTo(px, py);
            });
            if (loop.closed) ctx.closePath();
            ctx.stroke();
          }
          // Glowing iris center dots
          for (const irisIdx of [468, 473]) {
            const pt = lms[irisIdx];
            if (!pt) continue;
            ctx.fillStyle = '#ff9a3c';
            ctx.beginPath();
            ctx.arc(pt.x * cw, pt.y * ch, 2.5, 0, Math.PI * 2);
            ctx.fill();
          }
          ctx.restore();
        }
      }
    }

    if (!hasFace) return false;

    // Extract Euler angles from 4x4 facial transformation matrix
    if (res.facialTransformationMatrixes && res.facialTransformationMatrixes.length > 0) {
      const m = res.facialTransformationMatrixes[0].data;
      // Column-major 4x4 rotation block
      const r00 = m[0], r10 = m[1], r20 = m[2];
      const r21 = m[6], r22 = m[10];
      const pitch = Math.atan2(r21, r22) * (180 / Math.PI);
      const yaw = Math.atan2(-r20, Math.hypot(r00, r10)) * (180 / Math.PI);
      const roll = Math.atan2(r10, r00) * (180 / Math.PI);

      this.rawAngles = { angleX: -yaw, angleY: -pitch, angleZ: -roll };
      const calX = clamp((this.rawAngles.angleX - this.calibration.angleX) * 1.1, -20, 20);
      const calY = clamp((this.rawAngles.angleY - this.calibration.angleY) * 1.1, -15, 15);
      const calZ = clamp((this.rawAngles.angleZ - this.calibration.angleZ) * 0.95, -12, 12);

      outParams.AngleX = this.filter('AngleX', calX, dt);
      outParams.AngleY = this.filter('AngleY', calY, dt);
      outParams.AngleZ = this.filter('AngleZ', calZ, dt);
      outParams.BodyAngleX = this.filter('BodyX', calX * 0.32, dt);
      outParams.BodyAngleZ = this.filter('BodyZ', calZ * 0.28, dt);
    }

    // Map ARKit 52 Blendshapes into 84-layer RigParams
    if (res.faceBlendshapes && res.faceBlendshapes.length > 0) {
      const bs = new Map<string, number>();
      for (const c of res.faceBlendshapes[0].categories) bs.set(c.categoryName, c.score);
      const get = (k: string) => bs.get(k) ?? 0;

      // Eyes (mirrored so user's right eye drives character viewer-left eye naturally)
      const blinkR = get('eyeBlinkLeft');
      const blinkL = get('eyeBlinkRight');
      outParams.EyeROpen = this.filter('EyeROpen', clamp(1 - blinkR * 1.28, 0, 1.1), dt);
      outParams.EyeLOpen = this.filter('EyeLOpen', clamp(1 - blinkL * 1.28, 0, 1.1), dt);
      outParams.EyeRSmile = this.filter('EyeRSmile', clamp(get('eyeSquintLeft') * 1.3, 0, 1), dt);
      outParams.EyeLSmile = this.filter('EyeLSmile', clamp(get('eyeSquintRight') * 1.3, 0, 1), dt);

      const lookX = (get('eyeLookOutLeft') - get('eyeLookInLeft') + get('eyeLookInRight') - get('eyeLookOutRight')) * 0.65;
      const lookY = (get('eyeLookDownLeft') - get('eyeLookUpLeft') + get('eyeLookDownRight') - get('eyeLookUpRight')) * 0.65;
      outParams.EyeBallX = this.filter('EyeBallX', clamp(lookX, -1, 1), dt);
      outParams.EyeBallY = this.filter('EyeBallY', clamp(lookY, -1, 1), dt);

      // Eyebrows
      const browUp = get('browInnerUp');
      const browOutR = get('browOuterUpLeft') - get('browDownLeft');
      const browOutL = get('browOuterUpRight') - get('browDownRight');
      outParams.BrowRY = this.filter('BrowRY', clamp(browUp * 0.8 + browOutR * 0.7, -1, 1), dt);
      outParams.BrowLY = this.filter('BrowLY', clamp(browUp * 0.8 + browOutL * 0.7, -1, 1), dt);
      outParams.BrowRAngle = this.filter('BrowRAngle', clamp(get('browDownLeft') - browUp * 0.6, -1, 1), dt);
      outParams.BrowLAngle = this.filter('BrowLAngle', clamp(get('browDownRight') - browUp * 0.6, -1, 1), dt);
      outParams.BrowRForm = this.filter('BrowRForm', clamp(browUp - get('browDownLeft'), -1, 1), dt);
      outParams.BrowLForm = this.filter('BrowLForm', clamp(browUp - get('browDownRight'), -1, 1), dt);

      // Cheek Puff & AIUEO Mouth Mapping!
      outParams.CheekPuff = this.filter('CheekPuff', clamp(get('cheekPuff') * 1.5, 0, 1), dt);
      const jawOpen = clamp(get('jawOpen') * 1.55, 0, 1);
      const smile = (get('mouthSmileLeft') + get('mouthSmileRight')) * 0.5;
      const frown = (get('mouthFrownLeft') + get('mouthFrownRight')) * 0.5;
      const pucker = get('mouthPucker');
      const funnel = get('mouthFunnel');
      const stretch = (get('mouthStretchLeft') + get('mouthStretchRight')) * 0.5;

      outParams.MouthOpenY = this.filter('MouthOpenY', jawOpen, dt);
      outParams.MouthForm = this.filter('MouthForm', clamp(smile * 1.3 - frown * 1.1 - pucker * 0.8, -1, 1), dt);
      outParams.VowelA = this.filter('VowelA', clamp(jawOpen * (1 - pucker) * 1.1, 0, 1), dt);
      outParams.VowelI = this.filter('VowelI', clamp((smile + stretch) * 0.75 * (1 - jawOpen * 0.5), 0, 1), dt);
      outParams.VowelU = this.filter('VowelU', clamp(pucker * 1.25 * (1 - jawOpen * 0.7), 0, 1), dt);
      outParams.VowelE = this.filter('VowelE', clamp(jawOpen * 0.85 * clamp(smile + stretch + 0.2, 0, 1), 0, 1), dt);
      outParams.VowelO = this.filter('VowelO', clamp((funnel * 0.8 + pucker * 0.65) * clamp(jawOpen * 1.4, 0.2, 1), 0, 1), dt);
    }

    return true;
  }

  /** Step Web Audio FFT spectral-formant estimation to drive real AIUEO vowels from microphone! */
  updateMicLipSync(outParams: RigParams, dt: number): void {
    if (!this.telemetry.micActive || !this.analyser || !this.freqBins || !this.timeBins || !this.audioCtx) {
      return;
    }
    this.analyser.getByteFrequencyData(this.freqBins);
    this.analyser.getByteTimeDomainData(this.timeBins);

    // RMS volume
    let sumSq = 0;
    for (let i = 0; i < this.timeBins.length; i++) {
      const v = (this.timeBins[i] - 128) / 128;
      sumSq += v * v;
    }
    const rms = Math.sqrt(sumSq / this.timeBins.length);
    const level = clamp((rms - 0.015) * 6.2, 0, 1);
    this.telemetry.micLevel = level;

    // Band energies (approx formant regions: Low 150-550Hz, Mid 550-1500Hz, High 1500-3500Hz)
    const binHz = this.audioCtx.sampleRate / this.analyser.fftSize;
    const bandAvg = (loHz: number, hiHz: number) => {
      const i0 = Math.max(1, Math.floor(loHz / binHz));
      const i1 = Math.min(this.freqBins!.length - 1, Math.ceil(hiHz / binHz));
      let s = 0;
      for (let i = i0; i <= i1; i++) s += this.freqBins![i];
      return s / Math.max(1, i1 - i0 + 1) / 255;
    };

    const low = bandAvg(160, 520);
    const mid = bandAvg(520, 1450);
    const high = bandAvg(1450, 3400);

    let vA = 0, vI = 0, vU = 0, vE = 0, vO = 0;
    let detected: MouthViseme = 'closed';

    if (level > 0.08) {
      const total = low + mid + high + 1e-4;
      const rLow = low / total;
      const rMid = mid / total;
      const rHigh = high / total;

      if (rMid > 0.44 && level > 0.35) { vA = level; detected = 'A'; }
      else if (rHigh > 0.34) { vI = level; detected = 'I'; }
      else if (rLow > 0.56 && level < 0.45) { vU = level; detected = 'U'; }
      else if (rLow > 0.48) { vO = level; detected = 'O'; }
      else { vE = level; detected = 'E'; }
    }

    this.telemetry.detectedVowel = detected;
    outParams.MouthOpenY = this.filter('MicOpen', level, dt);
    outParams.VowelA = this.filter('MicA', vA, dt);
    outParams.VowelI = this.filter('MicI', vI, dt);
    outParams.VowelU = this.filter('MicU', vU, dt);
    outParams.VowelE = this.filter('MicE', vE, dt);
    outParams.VowelO = this.filter('MicO', vO, dt);
  }

  dispose(): void {
    this.stopWebcam();
    this.stopMic();
    this.landmarker?.close();
    this.landmarker = null;
  }
}
