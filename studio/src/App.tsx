import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  CameraOff,
  Crosshair,
  Download,
  Eye,
  EyeOff,
  Grid3X3,
  Layers,
  Mic,
  MicOff,
  Moon,
  RotateCcw,
  Sliders,
  Sparkles,
  Sun,
  Wind,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { clamp, lerp } from './engine/bezierWarp';
import { computeFrameKinematics } from './engine/deformer';
import { LocalFaceAndMicTracker } from './engine/faceTracker';
import { Physics3Engine } from './engine/physics';
import { EXPRESSION_PRESETS, HAND_ACTION_PRESETS, MOUTH_VISEME_BUTTONS, evalDemoChoreography } from './engine/presets';
import {
  ControlMode,
  LeftArmPose,
  MouthViseme,
  PhysicsSettings,
  RigDocument,
  RigParams,
  RightArmPose,
  TrackingTelemetry,
  createDefaultParams,
} from './engine/types';
import { WebGL2Live2DRenderer } from './engine/webglRenderer';

interface ParamSliderDef {
  key: keyof RigParams;
  label: string;
  min: number;
  max: number;
  step: number;
  unit?: string;
}

const PARAM_GROUPS: Array<{ title: string; items: ParamSliderDef[] }> = [
  {
    title: '头部九轴 & 身体呼吸',
    items: [
      { key: 'AngleX', label: '头部水平转角 (X)', min: -20, max: 20, step: 0.5, unit: '°' },
      { key: 'AngleY', label: '头部俯仰 (Y)', min: -15, max: 15, step: 0.5, unit: '°' },
      { key: 'AngleZ', label: '头部歪头 (Z)', min: -12, max: 12, step: 0.5, unit: '°' },
      { key: 'BodyAngleX', label: '身体左右倾转', min: -10, max: 10, step: 0.5, unit: '°' },
      { key: 'BodyAngleZ', label: '身体摇摆', min: -8, max: 8, step: 0.5, unit: '°' },
      { key: 'CheekPuff', label: '脸颊鼓气 (4×4 FFD)', min: 0, max: 1, step: 0.01 },
      { key: 'Blush', label: '双颊腮红浓度', min: 0, max: 1, step: 0.01 },
    ],
  },
  {
    title: '大小臂肩肘微调 (安全限位)',
    items: [
      { key: 'ShoulderL', label: '左大臂微摆', min: -10, max: 8, step: 0.5, unit: '°' },
      { key: 'ElbowL', label: '左肘关节微弯', min: -12, max: 10, step: 0.5, unit: '°' },
      { key: 'WristL', label: '左手腕微转', min: -12, max: 12, step: 0.5, unit: '°' },
      { key: 'ShoulderR', label: '右大臂 (提玩偶)', min: -6, max: 10, step: 0.5, unit: '°' },
      { key: 'ElbowR', label: '右肘关节微弯', min: -8, max: 12, step: 0.5, unit: '°' },
      { key: 'WristR', label: '右手腕微转', min: -10, max: 10, step: 0.5, unit: '°' },
    ],
  },
  {
    title: '果冻眼 & 1D 贝塞尔双眉',
    items: [
      { key: 'EyeROpen', label: '右眼睁合', min: 0, max: 1.15, step: 0.01 },
      { key: 'EyeLOpen', label: '左眼睁合', min: 0, max: 1.15, step: 0.01 },
      { key: 'EyeRSmile', label: '右眼微笑下睑', min: 0, max: 1, step: 0.01 },
      { key: 'EyeLSmile', label: '左眼微笑下睑', min: 0, max: 1, step: 0.01 },
      { key: 'EyeBallX', label: '眼球凝视 X', min: -1, max: 1, step: 0.01 },
      { key: 'EyeBallY', label: '眼球凝视 Y', min: -1, max: 1, step: 0.01 },
      { key: 'StarryEye', label: '星星眼特效', min: 0, max: 1, step: 0.01 },
      { key: 'BrowRY', label: '右眉高度', min: -1, max: 1, step: 0.02 },
      { key: 'BrowLY', label: '左眉高度', min: -1, max: 1, step: 0.02 },
      { key: 'BrowRAngle', label: '右眉倾角', min: -1, max: 1, step: 0.02 },
      { key: 'BrowLAngle', label: '左眉倾角', min: -1, max: 1, step: 0.02 },
      { key: 'BrowRForm', label: '右眉弯曲形', min: -1, max: 1, step: 0.02 },
      { key: 'BrowLForm', label: '左眉弯曲形', min: -1, max: 1, step: 0.02 },
    ],
  },
  {
    title: 'AIUEO & VBridger 口腔',
    items: [
      { key: 'MouthOpenY', label: '张嘴幅度', min: 0, max: 1, step: 0.01 },
      { key: 'MouthForm', label: '嘴角表情 (撇/笑)', min: -1, max: 1, step: 0.02 },
      { key: 'VowelA', label: '元音 A (4层)', min: 0, max: 1, step: 0.02 },
      { key: 'VowelI', label: '元音 I (露齿)', min: 0, max: 1, step: 0.02 },
      { key: 'VowelU', label: '元音 U (圆口)', min: 0, max: 1, step: 0.02 },
      { key: 'VowelE', label: '元音 E (4层)', min: 0, max: 1, step: 0.02 },
      { key: 'VowelO', label: '元音 O (嘟嘴)', min: 0, max: 1, step: 0.02 },
      { key: 'MouthCat', label: '猫嘴 :3', min: 0, max: 1, step: 0.02 },
    ],
  },
];

export default function App() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const overlayRef = useRef<HTMLCanvasElement | null>(null);

  const rendererRef = useRef<WebGL2Live2DRenderer | null>(null);
  const physicsRef = useRef<Physics3Engine>(new Physics3Engine());
  const trackerRef = useRef<LocalFaceAndMicTracker>(new LocalFaceAndMicTracker());

  const paramsRef = useRef<RigParams>(createDefaultParams());
  const targetParamsRef = useRef<RigParams>(createDefaultParams());
  const cursorTargetRef = useRef({ x: 0, y: 0 });
  const viewRef = useRef({ zoom: 1.0, panX: 0, panY: 0 });
  const dragRef = useRef<{ active: boolean; lastX: number; lastY: number }>({ active: false, lastX: 0, lastY: 0 });

  const [rig, setRig] = useState<RigDocument | null>(null);
  const [loadProgress, setLoadProgress] = useState({ loaded: 0, total: 90, ready: false, error: '' });
  const [triCount, setTriCount] = useState(0);
  const [fps, setFps] = useState(60);

  const [theme, setTheme] = useState<'dark' | 'light'>('dark');
  const [bgMode, setBgMode] = useState<'studio' | 'checker' | 'green'>('studio');
  const [mode, setMode] = useState<ControlMode>('cursor');
  const [activeExpr, setActiveExpr] = useState<string>('neutral');
  const [activeAction, setActiveAction] = useState<string>('default');
  const [rightArmPose, setRightArmPose] = useState<RightArmPose>('hold_mitu');
  const [leftArmPose, setLeftArmPose] = useState<LeftArmPose>('relaxed');
  const [showPlushie, setShowPlushie] = useState<boolean>(true);
  const [activeVowel, setActiveVowel] = useState<MouthViseme>('closed');
  const [talkDemo, setTalkDemo] = useState(false);
  const [inspectorTab, setInspectorTab] = useState<'params' | 'layers' | 'physics'>('params');
  const [compactTab, setCompactTab] = useState<'expr' | 'track' | 'params' | 'layers' | 'physics' | null>('expr');
  const [isCompact, setIsCompact] = useState(() => (typeof window !== 'undefined' ? window.innerWidth < 1120 : false));

  const [wireframe, setWireframe] = useState(false);
  const [translucentBrows, setTranslucentBrows] = useState(true);
  const [translucentLashes, setTranslucentLashes] = useState(false);
  const [bangsShadow, setBangsShadow] = useState(false);
  const [explode, setExplode] = useState(0);
  const [soloId, setSoloId] = useState<string | null>(null);
  const [hiddenIds, setHiddenIds] = useState<Set<string>>(() => new Set());
  const [collapsedGroups, setCollapsedGroups] = useState<Set<string>>(() => new Set());

  const [physSettings, setPhysSettings] = useState<PhysicsSettings>({
    enabled: true,
    gravityGain: 1.0,
    windStrength: 0.65,
    dampingScale: 1.0,
    autoBlink: true,
    breathing: true,
  });

  const [uiParams, setUiParams] = useState<RigParams>(createDefaultParams);
  const [zoomUi, setZoomUi] = useState(1.0);
  const [trackSmooth, setTrackSmooth] = useState(0.48);
  const [telemetry, setTelemetry] = useState<TrackingTelemetry>({
    active: false,
    loading: false,
    faceDetected: false,
    privacyMode: true,
    micActive: false,
    micLevel: 0,
    detectedVowel: 'closed',
    error: null,
  });

  // Sync refs for RAF loop without re-subscribing
  const modeRef = useRef(mode); modeRef.current = mode;
  const talkDemoRef = useRef(talkDemo); talkDemoRef.current = talkDemo;
  const compactSheetOpenRef = useRef(false);
  compactSheetOpenRef.current = isCompact && compactTab !== null;
  const sheetLiftRef = useRef(0);
  const physSettingsRef = useRef(physSettings); physSettingsRef.current = physSettings;
  const flagsRef = useRef({
    wireframe, translucentBrows, translucentLashes, bangsShadow, explode, soloId, hiddenIds,
    rightArmPose, leftArmPose, showPlushie,
  });
  flagsRef.current = {
    wireframe, translucentBrows, translucentLashes, bangsShadow, explode, soloId, hiddenIds,
    rightArmPose, leftArmPose, showPlushie,
  };

  useEffect(() => {
    const onResize = () => setIsCompact(window.innerWidth < 1120);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
  }, [theme]);

  // Load 84-layer rig.json + textures into WebGL2 renderer
  useEffect(() => {
    let cancelled = false;
    let renderer: WebGL2Live2DRenderer | null = null;

    async function init() {
      try {
        const resp = await fetch('./model/rig.json');
        if (!resp.ok) throw new Error(`HTTP ${resp.status} loading rig.json`);
        const doc = (await resp.json()) as RigDocument;
        if (cancelled) return;
        setRig(doc);
        setLoadProgress({ loaded: 0, total: doc.parts.length, ready: false, error: '' });

        const canvas = canvasRef.current;
        if (!canvas) return;
        renderer = new WebGL2Live2DRenderer(canvas, doc);
        rendererRef.current = renderer;

        await renderer.loadTextures((loaded, total) => {
          if (!cancelled) setLoadProgress({ loaded, total, ready: false, error: '' });
        });
        if (cancelled) return;
        setTriCount(renderer.getTotalTriangleCount());
        setLoadProgress({ loaded: doc.parts.length, total: doc.parts.length, ready: true, error: '' });
      } catch (err) {
        if (!cancelled) {
          setLoadProgress((s) => ({
            ...s,
            error: err instanceof Error ? err.message : '加载 84 层 WebGL2 模型失败',
          }));
        }
      }
    }

    void init();
    return () => {
      cancelled = true;
      renderer?.dispose();
      rendererRef.current = null;
      trackerRef.current.dispose();
    };
  }, []);

  // Main 60fps WebGL2 Render, Physics3 & Tracking RAF Loop
  useEffect(() => {
    if (!rig || !loadProgress.ready) return;
    let rafId = 0;
    let lastTime = performance.now();
    let fpsAccum = 0;
    let fpsFrames = 0;
    let uiSyncAccum = 0;
    let lastDetected = false;
    let demoClock = 0;

    const resizeCanvas = () => {
      const c = canvasRef.current;
      if (!c) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = Math.max(1, Math.floor(c.clientWidth * dpr));
      const h = Math.max(1, Math.floor(c.clientHeight * dpr));
      if (c.width !== w || c.height !== h) {
        c.width = w;
        c.height = h;
      }
    };

    const tick = (now: number) => {
      const dt = clamp((now - lastTime) * 0.001, 0.001, 0.05);
      lastTime = now;
      resizeCanvas();

      const curMode = modeRef.current;
      const p = paramsRef.current;
      const tgt = targetParamsRef.current;
      const tracker = trackerRef.current;

      if (curMode === 'cursor') {
        const cx = cursorTargetRef.current.x;
        const cy = cursorTargetRef.current.y;
        tgt.AngleX = cx * 18;
        tgt.AngleY = cy * 12;
        tgt.AngleZ = cx * 7.5;
        tgt.BodyAngleX = cx * 5.2;
        tgt.BodyAngleZ = cx * 3.6;
        tgt.EyeBallX = cx * 0.90;
        tgt.EyeBallY = cy * 0.75;
      } else if (curMode === 'demo') {
        demoClock += dt;
        evalDemoChoreography(demoClock, tgt);
      } else if (curMode === 'face') {
        tracker.updateWebcam(tgt, dt);
      }

      if (tracker.telemetry.micActive) {
        tracker.updateMicLipSync(tgt, dt);
      } else if (talkDemoRef.current && curMode !== 'demo' && curMode !== 'face') {
        const tNow = now * 0.001;
        const seq: MouthViseme[] = ['A', 'I', 'E', 'O', 'U', 'A', 'E', 'I', 'O', 'closed'];
        const pick = seq[Math.floor(tNow * 5.2) % seq.length];
        tgt.VowelA = pick === 'A' ? 0.95 : 0;
        tgt.VowelI = pick === 'I' ? 0.95 : 0;
        tgt.VowelU = pick === 'U' ? 0.95 : 0;
        tgt.VowelE = pick === 'E' ? 0.95 : 0;
        tgt.VowelO = pick === 'O' ? 0.95 : 0;
        tgt.MouthOpenY = pick === 'closed' ? 0 : 0.68 + 0.24 * Math.sin(tNow * 15);
        tgt.MouthCat = 0;
      }

      // Smooth exponential parameter blending (velvety cursor follow prevents head/hair jerks at 180Hz!)
      const k = curMode === 'face'
        ? 1 - Math.exp(-26 * dt)
        : curMode === 'cursor'
          ? 1 - Math.exp(-7.5 * dt)
          : 1 - Math.exp(-12 * dt);
      for (const key of Object.keys(p) as Array<keyof RigParams>) {
        p[key] = lerp(p[key], tgt[key], k);
      }

      // Step 17-chain Physics3 & compute unified Body->Neck->Head & Arm FK
      const phys = physicsRef.current.step(p, physSettingsRef.current, dt);
      const fk = computeFrameKinematics(rig.anchors, p, phys);

      // Gentle auto-framing when compact bottom sheet is open (keeps bunny ears clear of top bar!)
      const targetLift = compactSheetOpenRef.current ? -24 : 0;
      const targetScale = compactSheetOpenRef.current ? 0.84 : 1.0;
      sheetLiftRef.current = lerp(sheetLiftRef.current, targetLift, 1 - Math.exp(-10 * dt));
      const effZoom = viewRef.current.zoom * lerp(1.0, targetScale, Math.abs(sheetLiftRef.current) / 24);

      // Render all 84 hardware-stenciled WebGL2 ArtMeshes
      rendererRef.current?.render(p, phys, fk, flagsRef.current, {
        zoom: effZoom,
        panX: viewRef.current.panX,
        panY: viewRef.current.panY + sheetLiftRef.current,
      });

      // FPS & throttled UI sync — EXCEPT boolean `faceDetected` flips sync IMMEDIATELY!
      fpsAccum += dt;
      fpsFrames++;
      if (fpsAccum >= 0.45) {
        setFps(Math.round(fpsFrames / fpsAccum));
        fpsAccum = 0;
        fpsFrames = 0;
      }

      const nowDetected = tracker.telemetry.faceDetected;
      uiSyncAccum += dt;
      if (nowDetected !== lastDetected) {
        lastDetected = nowDetected;
        setTelemetry({ ...tracker.telemetry });
      }
      if (uiSyncAccum >= 0.066) {
        uiSyncAccum = 0;
        setUiParams({ ...p });
        if (tracker.telemetry.active || tracker.telemetry.micActive) {
          setTelemetry({ ...tracker.telemetry });
        }
      }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [rig, loadProgress.ready]);

  const applyExpression = useCallback((id: string) => {
    const preset = EXPRESSION_PRESETS.find((e) => e.id === id);
    if (!preset) return;
    setActiveExpr(id);
    Object.assign(targetParamsRef.current, preset.patch);
  }, []);

  const applyHandAction = useCallback((id: string) => {
    const act = HAND_ACTION_PRESETS.find((a) => a.id === id);
    if (!act) return;
    setActiveAction(id);
    setRightArmPose(act.rightArm);
    setLeftArmPose(act.leftArm);
    setShowPlushie(act.showPlushie);
    if (act.exprId) {
      applyExpression(act.exprId);
    }
  }, [applyExpression]);

  const applyVowel = useCallback((v: MouthViseme) => {
    const btn = MOUTH_VISEME_BUTTONS.find((b) => b.id === v);
    if (!btn) return;
    setTalkDemo(false);
    setActiveVowel(v);
    Object.assign(targetParamsRef.current, btn.patch);
  }, []);

  const setSingleParam = useCallback((key: keyof RigParams, value: number) => {
    targetParamsRef.current[key] = value;
    paramsRef.current[key] = value;
    setUiParams((prev) => ({ ...prev, [key]: value }));
  }, []);

  const toggleWebcam = useCallback(async () => {
    const tr = trackerRef.current;
    if (tr.telemetry.active) {
      tr.stopWebcam();
      setTelemetry({ ...tr.telemetry });
      if (modeRef.current === 'face') setMode('cursor');
      return;
    }
    if (!videoRef.current || !overlayRef.current) return;
    setMode('face');
    setTelemetry({ ...tr.telemetry, loading: true, error: null });
    try {
      await tr.startWebcam(videoRef.current, overlayRef.current);
      setTelemetry({ ...tr.telemetry });
    } catch {
      setTelemetry({ ...tr.telemetry });
      setMode('cursor');
    }
  }, []);

  const toggleMic = useCallback(async () => {
    const tr = trackerRef.current;
    if (tr.telemetry.micActive) {
      tr.stopMic();
      setTelemetry({ ...tr.telemetry });
      if (modeRef.current === 'mic') setMode('cursor');
      return;
    }
    try {
      await tr.startMic();
      setTelemetry({ ...tr.telemetry });
    } catch {
      setTelemetry({ ...tr.telemetry });
    }
  }, []);

  const handleModeChange = useCallback(
    (next: ControlMode) => {
      setMode(next);
      if (next === 'face' && !trackerRef.current.telemetry.active) {
        void toggleWebcam();
      } else if (next === 'mic' && !trackerRef.current.telemetry.micActive) {
        void toggleMic();
      }
    },
    [toggleWebcam, toggleMic],
  );

  const takeSnapshot = useCallback(() => {
    const c = canvasRef.current;
    if (!c) return;
    const link = document.createElement('a');
    link.download = `mimo_live2d_90layers_${Date.now()}.png`;
    link.href = c.toDataURL('image/png');
    link.click();
  }, []);

  const setZoom = useCallback((nextZoom: number, panY?: number) => {
    const z = clamp(nextZoom, 0.5, 2.8);
    viewRef.current.zoom = z;
    if (panY !== undefined) viewRef.current.panY = panY;
    setZoomUi(z);
  }, []);

  // Pointer interactions on WebGL2 Canvas
  const onPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const nx = clamp(((e.clientX - rect.left) / rect.width - 0.5) * 2, -1, 1);
    const ny = clamp(((e.clientY - rect.top) / rect.height - 0.34) * 2, -1, 1);

    if (dragRef.current.active) {
      viewRef.current.panX += e.clientX - dragRef.current.lastX;
      viewRef.current.panY += e.clientY - dragRef.current.lastY;
      dragRef.current.lastX = e.clientX;
      dragRef.current.lastY = e.clientY;
      return;
    }
    if (e.pointerType !== 'touch') {
      cursorTargetRef.current = { x: nx, y: ny };
    }
  };

  const onPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    dragRef.current = { active: true, lastX: e.clientX, lastY: e.clientY };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const onPointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    dragRef.current.active = false;
    e.currentTarget.releasePointerCapture(e.pointerId);
  };

  const onWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    setZoom(viewRef.current.zoom * (e.deltaY < 0 ? 1.09 : 0.92));
  };

  const layerGroups = useMemo(() => {
    if (!rig) return [];
    const map = new Map<string, typeof rig.parts>();
    for (const p of [...rig.parts].reverse()) {
      const list = map.get(p.group) ?? [];
      list.push(p);
      map.set(p.group, list);
    }
    return Array.from(map.entries());
  }, [rig]);

  const defaultMap = useMemo(() => createDefaultParams(), []);

  // Shared reusable UI blocks rendered in BOTH Desktop docks (>= 1120px) and Split-Pane Bottom Sheet (< 1120px)
  const renderExprAndVowelBlock = () => (
    <>
      <div className="exprGrid">
        {EXPRESSION_PRESETS.map((ex) => (
          <button
            key={ex.id}
            className={`pillBtn ${activeExpr === ex.id ? 'active' : ''}`}
            onClick={() => applyExpression(ex.id)}
          >
            {ex.label}
          </button>
        ))}
      </div>
      <div className="cardTitle" style={{ marginTop: 4 }}>
        <span>AIUEO 唇形</span>
        <button
          className={`miniBtn ${talkDemo ? 'solo' : ''}`}
          style={talkDemo ? { background: 'var(--accent)', borderColor: 'var(--accent)' } : undefined}
          onClick={() => setTalkDemo((v) => !v)}
        >
          {talkDemo ? '停止朗读' : 'AIUEO 朗读'}
        </button>
      </div>
      <div className="vowelRow">
        {MOUTH_VISEME_BUTTONS.map((vb) => (
          <button
            key={vb.id}
            className={`vowelBtn ${!talkDemo && activeVowel === vb.id ? 'active' : ''}`}
            onClick={() => applyVowel(vb.id)}
          >
            {vb.label}
          </button>
        ))}
      </div>
    </>
  );

  const renderHandActionsBlock = () => (
    <>
      <div className="exprGrid">
        {HAND_ACTION_PRESETS.map((act) => (
          <button
            key={act.id}
            className={`pillBtn ${activeAction === act.id ? 'active' : ''}`}
            onClick={() => applyHandAction(act.id)}
          >
            {act.label}
          </button>
        ))}
      </div>
      <div className="cardTitle" style={{ marginTop: 4 }}>
        <span>右手姿态</span>
        <button
          className={`miniBtn ${rightArmPose === 'hold_mitu' && showPlushie ? 'solo' : ''}`}
          disabled={rightArmPose !== 'hold_mitu'}
          style={
            rightArmPose !== 'hold_mitu'
              ? { opacity: 0.55, cursor: 'not-allowed' }
              : showPlushie
                ? { background: 'var(--accent)', borderColor: 'var(--accent)' }
                : undefined
          }
          onClick={() => setShowPlushie((v) => !v)}
          title={rightArmPose !== 'hold_mitu' ? '右手做手势时已自动暂放米兔玩偶' : '切换是否手持米兔玩偶'}
        >
          {rightArmPose !== 'hold_mitu' ? '玩偶已暂放' : showPlushie ? '米兔：持握' : '米兔：隐藏'}
        </button>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 5 }}>
        {(
          [
            ['hold_mitu', '提米兔'],
            ['peace', '比耶 ✌️'],
            ['thumbsup', '比赞 👍'],
          ] as Array<[RightArmPose, string]>
        ).map(([pid, lbl]) => (
          <button
            key={pid}
            className={`pillBtn ${rightArmPose === pid ? 'active' : ''}`}
            style={{ padding: '5px 4px', fontSize: 11.5 }}
            onClick={() => {
              setActiveAction('custom');
              setRightArmPose(pid);
              if (pid === 'hold_mitu') setShowPlushie(true);
            }}
          >
            {lbl}
          </button>
        ))}
      </div>
      <div className="cardTitle" style={{ marginTop: 2 }}>
        <span>左手姿态</span>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 5 }}>
        {(
          [
            ['relaxed', '自然垂落'],
            ['wave', '招手 👋'],
            ['point', '戳脸 ☝️'],
          ] as Array<[LeftArmPose, string]>
        ).map(([pid, lbl]) => (
          <button
            key={pid}
            className={`pillBtn ${leftArmPose === pid ? 'active' : ''}`}
            style={{ padding: '5px 4px', fontSize: 11.5 }}
            onClick={() => {
              setActiveAction('custom');
              setLeftArmPose(pid);
            }}
          >
            {lbl}
          </button>
        ))}
      </div>
    </>
  );

  const renderTrackingControls = () => (
    <>
      <div style={{ display: 'flex', gap: 6 }}>
        <button
          className={`pillBtn ${telemetry.active ? 'active' : ''}`}
          style={{ flex: 1, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 5 }}
          onClick={() => void toggleWebcam()}
        >
          {telemetry.active ? <CameraOff size={13} /> : <Camera size={13} />}
          {telemetry.loading ? '加载模型...' : telemetry.active ? '关闭面捕' : '开启摄像头面捕'}
        </button>
        <button
          className={`pillBtn ${telemetry.micActive ? 'active' : ''}`}
          style={{ width: 88, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 4 }}
          onClick={() => void toggleMic()}
        >
          {telemetry.micActive ? <MicOff size={13} /> : <Mic size={13} />}
          麦克风
        </button>
      </div>

      {telemetry.active && (
        <>
          <div style={{ display: 'flex', gap: 6 }}>
            <button
              className={`pillBtn ${telemetry.privacyMode ? 'active' : ''}`}
              style={{ flex: 1, padding: '5px 6px', fontSize: 11.5 }}
              onClick={() => {
                const next = !telemetry.privacyMode;
                trackerRef.current.setPrivacyMode(next);
                setTelemetry((t) => ({ ...t, privacyMode: next }));
              }}
            >
              {telemetry.privacyMode ? '隐私点云：开' : '隐私点云：关'}
            </button>
            <button
              className="pillBtn"
              style={{ flex: 1, padding: '5px 6px', fontSize: 11.5 }}
              onClick={() => trackerRef.current.calibrateNeutral()}
            >
              校准中立姿态
            </button>
          </div>
          <div className="sliderRow">
            <div className="sliderHead">
              <span>One-Euro 平滑</span>
              <span>{Math.round(trackSmooth * 100)}%</span>
            </div>
            <input
              type="range"
              min={0}
              max={100}
              value={Math.round(trackSmooth * 100)}
              onChange={(e) => {
                const v = Number(e.target.value) / 100;
                setTrackSmooth(v);
                trackerRef.current.setSmoothing(v);
              }}
            />
          </div>
        </>
      )}

      {telemetry.micActive && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          <div className="sliderHead">
            <span>实时语音口型</span>
            <strong>{telemetry.detectedVowel.toUpperCase()}</strong>
          </div>
          <div className="micMeter">
            <div className="micFill" style={{ width: `${Math.round(telemetry.micLevel * 100)}%` }} />
          </div>
        </div>
      )}

      {telemetry.error && (
        <div style={{ fontSize: 11, color: '#ff7b72', lineHeight: 1.4 }}>{telemetry.error}</div>
      )}
    </>
  );

  const renderParamsContent = () => (
    <>
      <div style={{ fontSize: 11, color: 'var(--text-secondary)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <span>双击任意滑杆可复位</span>
        <button
          className="miniBtn"
          onClick={() => {
            const d = createDefaultParams();
            targetParamsRef.current = { ...d };
            paramsRef.current = { ...d };
            setUiParams(d);
            setActiveExpr('neutral');
            setActiveVowel('closed');
            setTalkDemo(false);
          }}
        >
          全部归零
        </button>
      </div>
      {PARAM_GROUPS.map((grp) => (
        <React.Fragment key={grp.title}>
          <div className="paramGroupTitle">{grp.title}</div>
          {grp.items.map((item) => (
            <div className="sliderRow" key={item.key}>
              <div className="sliderHead">
                <strong>{item.label}</strong>
                <span>
                  {uiParams[item.key].toFixed(item.step >= 1 ? 0 : 2)}
                  {item.unit ?? ''}
                </span>
              </div>
              <input
                type="range"
                min={item.min}
                max={item.max}
                step={item.step}
                value={uiParams[item.key]}
                onDoubleClick={() => setSingleParam(item.key, defaultMap[item.key])}
                onChange={(e) => {
                  if (mode === 'cursor' || mode === 'demo') setMode('manual');
                  setSingleParam(item.key, Number(e.target.value));
                }}
              />
            </div>
          ))}
        </React.Fragment>
      ))}
    </>
  );

  const renderLayersContent = () => (
    <>
      <div className="sliderRow">
        <div className="sliderHead">
          <strong>{rig?.totalLayers ?? 90}层径向爆炸拆解</strong>
          <span>{Math.round(explode * 100)}%</span>
        </div>
        <input
          type="range"
          min={0}
          max={100}
          value={Math.round(explode * 100)}
          onChange={(e) => setExplode(Number(e.target.value) / 100)}
        />
      </div>
      <div style={{ display: 'flex', gap: 6 }}>
        <button className="miniBtn" style={{ flex: 1 }} onClick={() => setSoloId(null)}>
          取消独显
        </button>
        <button
          className="miniBtn"
          style={{ flex: 1 }}
          onClick={() => {
            setHiddenIds(new Set());
            setSoloId(null);
            setExplode(0);
          }}
        >
          重置全部图层
        </button>
      </div>

      {layerGroups.map(([grpName, items]) => {
        const isCollapsed = collapsedGroups.has(grpName);
        return (
          <div className="layerGroup" key={grpName}>
            <div
              className="layerGroupHead"
              onClick={() =>
                setCollapsedGroups((prev) => {
                  const next = new Set(prev);
                  if (next.has(grpName)) next.delete(grpName);
                  else next.add(grpName);
                  return next;
                })
              }
            >
              <span>{grpName}</span>
              <span style={{ color: 'var(--text-secondary)', fontWeight: 400 }}>{items.length} 层</span>
            </div>
            {!isCollapsed &&
              items.map((p) => {
                const hidden = hiddenIds.has(p.id);
                return (
                  <div className="layerRow" key={p.id}>
                    <button
                      className="miniBtn"
                      style={{ padding: '2px 4px', border: 'none', background: 'transparent' }}
                      onClick={() =>
                        setHiddenIds((prev) => {
                          const next = new Set(prev);
                          if (next.has(p.id)) next.delete(p.id);
                          else next.add(p.id);
                          return next;
                        })
                      }
                    >
                      {hidden ? <EyeOff size={12} color="#6b7280" /> : <Eye size={12} />}
                    </button>
                    <span className="layerZ">{String(p.zIndex).padStart(2, '0')}</span>
                    <span className="layerLabel" title={`${p.id} (${p.meshCols}×${p.meshRows})`}>
                      {p.name}
                    </span>
                    <button
                      className={`miniBtn ${soloId === p.id ? 'solo' : ''}`}
                      onClick={() => setSoloId((s) => (s === p.id ? null : p.id))}
                    >
                      独显
                    </button>
                  </div>
                );
              })}
          </div>
        );
      })}
    </>
  );

  const renderPhysicsContent = () => (
    <>
      <div className="paramGroupTitle">Physics3 16 组近临界阻尼摆锤</div>
      <button
        className="pillBtn active"
        onClick={() => physicsRef.current.triggerWindGust(9.4)}
        style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 6 }}
      >
        <Wind size={13} /> 吹一阵强风（顺滑4骨骼甩尾）
      </button>
      <div className="toggleRow">
        <span>启用物理摆锤仿真</span>
        <input
          type="checkbox"
          checked={physSettings.enabled}
          onChange={(e) => setPhysSettings((s) => ({ ...s, enabled: e.target.checked }))}
        />
      </div>
      <div className="toggleRow">
        <span>自然随机眨眼 (2.2s–5.0s)</span>
        <input
          type="checkbox"
          checked={physSettings.autoBlink}
          onChange={(e) => setPhysSettings((s) => ({ ...s, autoBlink: e.target.checked }))}
        />
      </div>
      <div className="toggleRow">
        <span>胸腔呼吸起伏</span>
        <input
          type="checkbox"
          checked={physSettings.breathing}
          onChange={(e) => setPhysSettings((s) => ({ ...s, breathing: e.target.checked }))}
        />
      </div>
      <div className="sliderRow">
        <div className="sliderHead">
          <strong>物理摆幅增益</strong>
          <span>{physSettings.gravityGain.toFixed(2)}</span>
        </div>
        <input
          type="range"
          min={0}
          max={200}
          value={Math.round(physSettings.gravityGain * 100)}
          onChange={(e) => setPhysSettings((s) => ({ ...s, gravityGain: Number(e.target.value) / 100 }))}
        />
      </div>
      <div className="sliderRow">
        <div className="sliderHead">
          <strong>环境微风强度</strong>
          <span>{physSettings.windStrength.toFixed(2)}</span>
        </div>
        <input
          type="range"
          min={0}
          max={160}
          value={Math.round(physSettings.windStrength * 100)}
          onChange={(e) => setPhysSettings((s) => ({ ...s, windStrength: Number(e.target.value) / 100 }))}
        />
      </div>
      <div className="sliderRow">
        <div className="sliderHead">
          <strong>阻尼系数</strong>
          <span>{physSettings.dampingScale.toFixed(2)}</span>
        </div>
        <input
          type="range"
          min={50}
          max={200}
          value={Math.round(physSettings.dampingScale * 100)}
          onChange={(e) => setPhysSettings((s) => ({ ...s, dampingScale: Number(e.target.value) / 100 }))}
        />
      </div>

      <div className="paramGroupTitle">二次元渲染通道 (WebGL2 Shader)</div>
      <div className="toggleRow">
        <span>透眉 (刘海上层 68% 半透)</span>
        <input type="checkbox" checked={translucentBrows} onChange={(e) => setTranslucentBrows(e.target.checked)} />
      </div>
      <div className="toggleRow">
        <span>透眼 (上睫毛 28% 半透)</span>
        <input type="checkbox" checked={translucentLashes} onChange={(e) => setTranslucentLashes(e.target.checked)} />
      </div>
      <div className="toggleRow">
        <span>刘海额头动态投影 (Stencil)</span>
        <input type="checkbox" checked={bangsShadow} onChange={(e) => setBangsShadow(e.target.checked)} />
      </div>
      <div className="toggleRow">
        <span>ArtMesh {rig?.totalLayers ?? 90}层实时三角线框</span>
        <input type="checkbox" checked={wireframe} onChange={(e) => setWireframe(e.target.checked)} />
      </div>
    </>
  );

  return (
    <div className={`studioRoot ${bgMode === 'checker' ? 'bg-checker' : bgMode === 'green' ? 'bg-green' : ''}`}>
      <canvas
        ref={canvasRef}
        className="webglCanvas"
        onPointerMove={onPointerMove}
        onPointerDown={onPointerDown}
        onPointerUp={onPointerUp}
        onDoubleClick={() => {
          viewRef.current = { zoom: 1.0, panX: 0, panY: 0 };
          setZoomUi(1.0);
        }}
        onWheel={onWheel}
      />

      {!loadProgress.ready && (
        <div className="loadingMask">
          <div style={{ fontSize: 15, fontWeight: 600 }}>
            {loadProgress.error || `正在加载 ${loadProgress.total} 层 WebGL2 ArtMesh (${loadProgress.loaded} / ${loadProgress.total})...`}
          </div>
        </div>
      )}

      {/* Clean Floating Top Bar */}
      <div className="topBar">
        <div className="brandTitle glass">MiMo Studio</div>

        <div className="segmented glass">
          {(
            [
              ['cursor', '跟随'],
              ['demo', '演示'],
              ['face', '面捕'],
              ['mic', '麦克风'],
              ['manual', '手动'],
            ] as Array<[ControlMode, string]>
          ).map(([id, label]) => (
            <button
              key={id}
              className={`segBtn ${mode === id ? 'active' : ''}`}
              onClick={() => handleModeChange(id)}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="utilBar glass">
          <button
            className={`iconBtn ${wireframe ? 'active' : ''}`}
            onClick={() => setWireframe((v) => !v)}
            title="90层三角网格线框"
          >
            <Grid3X3 size={14} /> 线框
          </button>
          <button
            className="iconBtn"
            onClick={() => setBgMode((b) => (b === 'studio' ? 'checker' : b === 'checker' ? 'green' : 'studio'))}
            title="切换背景 (工作室/透明/绿幕)"
          >
            <Layers size={14} /> {bgMode === 'studio' ? '工作室' : bgMode === 'checker' ? '透明格' : '绿幕'}
          </button>
          <button className="iconBtn" onClick={takeSnapshot} title="导出高清 PNG 快照">
            <Download size={14} /> 快照
          </button>
          <button className="iconBtn" onClick={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))} title="切换浅/暗色主题">
            {theme === 'dark' ? <Sun size={14} /> : <Moon size={14} />}
          </button>
        </div>
      </div>

      {/* Persistent Webcam Video + Privacy Wireframe Container (mounted once across all widths!) */}
      <div className={`compactPiP ${telemetry.active ? '' : 'idle'}`}>
        <video
          ref={videoRef}
          className="camVideo"
          muted
          playsInline
          style={{ opacity: telemetry.privacyMode ? 0 : 1 }}
        />
        <canvas ref={overlayRef} className="camOverlay" width={240} height={180} />
        <div className={`camStatus ${telemetry.faceDetected ? 'ok' : ''}`}>
          {telemetry.faceDetected ? '追踪中' : '等待人脸'}
        </div>
      </div>

      {/* Desktop Floating Left Column (>= 1120px) */}
      <div className="leftDock">
        <div className="card glass">
          <div className="cardTitle">
            <span>手部动作 & 姿态切换</span>
          </div>
          {renderHandActionsBlock()}
        </div>

        <div className="card glass">
          <div className="cardTitle">
            <span>表情与口型</span>
            <Sparkles size={13} />
          </div>
          {renderExprAndVowelBlock()}
        </div>

        <div className="card glass">
          <div className="cardTitle">
            <span>本地实时面捕 & 口型</span>
            {telemetry.active && (
              <span style={{ color: telemetry.faceDetected ? '#4ef5b8' : 'var(--text-secondary)' }}>
                {telemetry.faceDetected ? 'ARKit 52 追踪中' : '等待人脸'}
              </span>
            )}
          </div>
          {renderTrackingControls()}
        </div>
      </div>

      {/* Desktop Floating Right Inspector (>= 1120px) */}
      <div className="rightInspector glass">
        <div className="tabBar">
          <button className={`tabBtn ${inspectorTab === 'params' ? 'active' : ''}`} onClick={() => setInspectorTab('params')}>
            <Sliders size={12} style={{ verticalAlign: -2, marginRight: 4 }} /> 参数
          </button>
          <button className={`tabBtn ${inspectorTab === 'layers' ? 'active' : ''}`} onClick={() => setInspectorTab('layers')}>
            <Layers size={12} style={{ verticalAlign: -2, marginRight: 4 }} /> 图层 ({rig?.totalLayers ?? 90})
          </button>
          <button className={`tabBtn ${inspectorTab === 'physics' ? 'active' : ''}`} onClick={() => setInspectorTab('physics')}>
            <Wind size={12} style={{ verticalAlign: -2, marginRight: 4 }} /> 物理
          </button>
        </div>

        <div className="inspectorBody">
          {inspectorTab === 'params' && renderParamsContent()}
          {inspectorTab === 'layers' && renderLayersContent()}
          {inspectorTab === 'physics' && renderPhysicsContent()}
        </div>
      </div>

      {/* Compact / Split-Pane Non-Blocking Bottom Sheet (< 1120px) */}
      {isCompact && compactTab && (
        <div className="compactSheet glass">
          <div className="sheetHeader">
            <span>
              {compactTab === 'expr' && '手部动作 · 表情与 AIUEO 口型'}
              {compactTab === 'track' && '本地 ARKit 52 面捕 & 麦克风'}
              {compactTab === 'params' && '35 维精细绑定参数'}
              {compactTab === 'layers' && `${rig?.totalLayers ?? 90} 层图层树 & 爆炸拆解`}
              {compactTab === 'physics' && 'Physics3 物理 · 吹风 · 二次元通道'}
            </span>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <span className="fpsTag">{fps} FPS · {triCount.toLocaleString()} Tris</span>
              <button className="miniBtn" onClick={() => setCompactTab(null)} title="收起面板">
                <X size={12} />
              </button>
            </div>
          </div>
          <div className="sheetBody">
            {compactTab === 'expr' && (
              <>
                {renderHandActionsBlock()}
                <div style={{ height: 6 }} />
                {renderExprAndVowelBlock()}
              </>
            )}
            {compactTab === 'track' && renderTrackingControls()}
            {compactTab === 'params' && renderParamsContent()}
            {compactTab === 'layers' && renderLayersContent()}
            {compactTab === 'physics' && renderPhysicsContent()}
          </div>
        </div>
      )}

      {/* Compact / Split-Pane 5-Tab Bottom Dock (< 1120px) */}
      <div className="compactDock glass">
        {(
          [
            ['expr', '动作·表情', Sparkles],
            ['track', '面捕', Camera],
            ['params', '参数', Sliders],
            ['layers', `图层(${rig?.totalLayers ?? 90})`, Layers],
            ['physics', '物理·吹风', Wind],
          ] as const
        ).map(([id, label, Icon]) => (
          <button
            key={id}
            className={`dockTab ${compactTab === id ? 'active' : ''}`}
            onClick={() => setCompactTab((cur) => (cur === id ? null : id))}
          >
            <Icon size={13} />
            <span>{label}</span>
            {id === 'track' && (telemetry.active || telemetry.micActive) && <span className="liveDot" />}
          </button>
        ))}
      </div>

      {/* Bottom Floating View Capsule */}
      <div className="bottomBar glass">
        <button className="iconBtn" onClick={() => setZoom(viewRef.current.zoom * 0.88)} title="缩小">
          <ZoomOut size={14} />
        </button>
        <span style={{ minWidth: 42, textAlign: 'center', fontSize: 12 }}>{Math.round(zoomUi * 100)}%</span>
        <button className="iconBtn" onClick={() => setZoom(viewRef.current.zoom * 1.12)} title="放大">
          <ZoomIn size={14} />
        </button>
        <button className="iconBtn" onClick={() => setZoom(2.1, 310)} title="面部近景特写">
          <Crosshair size={14} /> 面部
        </button>
        <button
          className="iconBtn"
          onClick={() => {
            viewRef.current = { zoom: 1.0, panX: 0, panY: 0 };
            setZoomUi(1.0);
          }}
          title="重置视角"
        >
          <RotateCcw size={14} />
        </button>
        <span className="fpsTag">
          {fps} FPS · {triCount.toLocaleString()} Tris
        </span>
      </div>
    </div>
  );
}
