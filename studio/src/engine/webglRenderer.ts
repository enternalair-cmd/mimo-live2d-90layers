/**
 * Zero-SDK WebGL2 Commercial Live2D ArtMesh Renderer.
 *
 * Features:
 *  - Premultiplied-alpha textured triangle mesh rendering (`u_mode == 0`)
 *  - Live 84-Layer Deformed ArtMesh Wireframe Overlay (`u_mode == 1`)
 *  - WebGL2 Hardware Stencil Buffer Masking (`u_mode == 2`):
 *      ref=1: eye_R_sclera -> iris, highlights, starry
 *      ref=2: eye_L_sclera -> iris, highlights, starry
 *      ref=3: mouth_A/E_cavity -> tongue & teeth
 *      ref=4: neck_skin -> neck_shadow
 *      ref=5: face_base -> cheek_blush & Dynamic Bangs Forehead Cast Shadow
 *  - Dynamic Bangs Forehead Cast Shadow (`u_mode == 3`, soft cool-indigo multiply tint)
 *  - Authentic Anime Dual-Pass Rendering:
 *      透眉 (Translucent Brows Over Bangs @ 68% alpha)
 *      透眼 (Translucent Upper Lashes Over Bangs @ 28% alpha)
 */

import { clamp } from './bezierWarp';
import { ArtMeshData, FrameKinematics, buildArtMesh, deformAllMeshes } from './deformer';
import type { PhysicsOutputs, RenderFlags, RigDocument, RigParams } from './types';

const VS_SRC = `#version 300 es
precision highp float;

in vec2 a_pos;
in vec2 a_uv;

uniform vec2 u_canvasSize;
uniform vec2 u_viewportSize;
uniform float u_zoom;
uniform vec2 u_pan;
uniform vec2 u_extraOffset;

out vec2 v_uv;
out vec2 v_canvasPos;

void main() {
  v_uv = a_uv;
  vec2 p = a_pos + u_extraOffset;
  v_canvasPos = p;

  // Fit 1024x1536 model cleanly into viewport while preserving exact aspect ratio
  float fitScale = min(u_viewportSize.x / u_canvasSize.x, u_viewportSize.y / u_canvasSize.y) * 0.94 * u_zoom;
  vec2 centered = (p - u_canvasSize * 0.5) * fitScale + u_pan;

  vec2 ndc = vec2(
    centered.x / (u_viewportSize.x * 0.5),
    -centered.y / (u_viewportSize.y * 0.5)
  );
  gl_Position = vec4(ndc, 0.0, 1.0);
}
`;

const FS_SRC = `#version 300 es
precision highp float;

in vec2 v_uv;
in vec2 v_canvasPos;
uniform sampler2D u_tex;
uniform float u_alpha;
uniform int u_mode; // 0=normal, 1=wireframe, 2=stencil mask write, 3=bangs cast shadow
uniform vec4 u_tint;

out vec4 outColor;

void main() {
  if (u_mode == 1) {
    outColor = u_tint;
    return;
  }

  vec4 c = texture(u_tex, v_uv);

  if (u_mode == 2) {
    if (c.a < 0.08) discard;
    outColor = vec4(0.0);
    return;
  }

  if (u_mode == 3) {
    // Dynamic soft bangs shadow strictly masked to upper forehead (NEVER casts ghost outlines onto eyes/cheeks!)
    float fhMask = smoothstep(262.0, 226.0, v_canvasPos.y);
    float sa = c.a * u_alpha * fhMask;
    if (sa < 0.005) discard;
    vec3 shRgb = u_tint.rgb * sa;
    outColor = vec4(shRgb, sa);
    return;
  }

  // Standard premultiplied alpha output (textures uploaded with UNPACK_PREMULTIPLY_ALPHA_WEBGL = true)
  float a = c.a * u_alpha;
  if (a < 0.003) discard;
  outColor = vec4(c.rgb * u_alpha, a);
}
`;

interface GpuPart {
  mesh: ArtMeshData;
  tex: WebGLTexture;
  posBuf: WebGLBuffer;
  uvBuf: WebGLBuffer;
  idxBuf: WebGLBuffer;
  wireBuf: WebGLBuffer;
  vao: WebGLVertexArrayObject;
  wireVao: WebGLVertexArrayObject;
}

export class WebGL2Live2DRenderer {
  private gl: WebGL2RenderingContext;
  private prog: WebGLProgram;
  private rig: RigDocument;
  private gpuParts: GpuPart[] = [];
  private partMap = new Map<string, GpuPart>();

  private uCanvasSize: WebGLUniformLocation;
  private uViewportSize: WebGLUniformLocation;
  private uZoom: WebGLUniformLocation;
  private uPan: WebGLUniformLocation;
  private uExtraOffset: WebGLUniformLocation;
  private uTex: WebGLUniformLocation;
  private uAlpha: WebGLUniformLocation;
  private uMode: WebGLUniformLocation;
  private uTint: WebGLUniformLocation;

  private disposed = false;

  constructor(canvas: HTMLCanvasElement, rig: RigDocument) {
    const gl = canvas.getContext('webgl2', {
      alpha: true,
      antialias: true,
      stencil: true,
      premultipliedAlpha: true,
      preserveDrawingBuffer: true,
    });
    if (!gl) {
      throw new Error('WebGL2 context unavailable on this browser.');
    }
    this.gl = gl;
    this.rig = rig;
    this.prog = this.createProgram(VS_SRC, FS_SRC);

    this.uCanvasSize = gl.getUniformLocation(this.prog, 'u_canvasSize')!;
    this.uViewportSize = gl.getUniformLocation(this.prog, 'u_viewportSize')!;
    this.uZoom = gl.getUniformLocation(this.prog, 'u_zoom')!;
    this.uPan = gl.getUniformLocation(this.prog, 'u_pan')!;
    this.uExtraOffset = gl.getUniformLocation(this.prog, 'u_extraOffset')!;
    this.uTex = gl.getUniformLocation(this.prog, 'u_tex')!;
    this.uAlpha = gl.getUniformLocation(this.prog, 'u_alpha')!;
    this.uMode = gl.getUniformLocation(this.prog, 'u_mode')!;
    this.uTint = gl.getUniformLocation(this.prog, 'u_tint')!;
  }

  private compileShader(type: number, src: string): WebGLShader {
    const gl = this.gl;
    const s = gl.createShader(type)!;
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
      const log = gl.getShaderInfoLog(s);
      gl.deleteShader(s);
      throw new Error(`Shader compile error: ${log}`);
    }
    return s;
  }

  private createProgram(vsSrc: string, fsSrc: string): WebGLProgram {
    const gl = this.gl;
    const vs = this.compileShader(gl.VERTEX_SHADER, vsSrc);
    const fs = this.compileShader(gl.FRAGMENT_SHADER, fsSrc);
    const prog = gl.createProgram()!;
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      throw new Error(`Program link error: ${gl.getProgramInfoLog(prog)}`);
    }
    return prog;
  }

  async loadTextures(onProgress?: (loaded: number, total: number) => void): Promise<void> {
    const gl = this.gl;
    const parts = this.rig.parts;
    let loaded = 0;

    const aPos = gl.getAttribLocation(this.prog, 'a_pos');
    const aUv = gl.getAttribLocation(this.prog, 'a_uv');

    const loadImg = (url: string): Promise<HTMLImageElement> =>
      new Promise((resolve, reject) => {
        const im = new Image();
        im.crossOrigin = 'anonymous';
        im.onload = () => resolve(im);
        im.onerror = () => reject(new Error(`Failed to load part texture: ${url}`));
        im.src = url;
      });

    const images = await Promise.all(
      parts.map(async (p) => {
        const im = await loadImg(p.src);
        loaded++;
        onProgress?.(loaded, parts.length);
        return im;
      }),
    );

    if (this.disposed) return;

    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    for (let i = 0; i < parts.length; i++) {
      const part = parts[i];
      const im = images[i];
      const mesh = buildArtMesh(part);

      const tex = gl.createTexture()!;
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, im);

      const posBuf = gl.createBuffer()!;
      gl.bindBuffer(gl.ARRAY_BUFFER, posBuf);
      gl.bufferData(gl.ARRAY_BUFFER, mesh.deformedPos, gl.DYNAMIC_DRAW);

      const uvBuf = gl.createBuffer()!;
      gl.bindBuffer(gl.ARRAY_BUFFER, uvBuf);
      gl.bufferData(gl.ARRAY_BUFFER, mesh.uvs, gl.STATIC_DRAW);

      const idxBuf = gl.createBuffer()!;
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, idxBuf);
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, mesh.indices, gl.STATIC_DRAW);

      const wireBuf = gl.createBuffer()!;
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, wireBuf);
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, mesh.wireIndices, gl.STATIC_DRAW);

      const vao = gl.createVertexArray()!;
      gl.bindVertexArray(vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, posBuf);
      gl.enableVertexAttribArray(aPos);
      gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);
      gl.bindBuffer(gl.ARRAY_BUFFER, uvBuf);
      gl.enableVertexAttribArray(aUv);
      gl.vertexAttribPointer(aUv, 2, gl.FLOAT, false, 0, 0);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, idxBuf);

      const wireVao = gl.createVertexArray()!;
      gl.bindVertexArray(wireVao);
      gl.bindBuffer(gl.ARRAY_BUFFER, posBuf);
      gl.enableVertexAttribArray(aPos);
      gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, wireBuf);

      gl.bindVertexArray(null);

      const gpuPart: GpuPart = { mesh, tex, posBuf, uvBuf, idxBuf, wireBuf, vao, wireVao };
      this.gpuParts.push(gpuPart);
      this.partMap.set(part.id, gpuPart);
    }
  }

  getTotalTriangleCount(): number {
    let total = 0;
    for (const gp of this.gpuParts) total += gp.mesh.indices.length / 3;
    return total;
  }

  private drawMeshTextured(gp: GpuPart, alpha: number, mode = 0, tint: [number, number, number, number] = [0, 0, 0, 1], extraX = 0, extraY = 0): void {
    const gl = this.gl;
    gl.uniform1i(this.uMode, mode);
    gl.uniform1f(this.uAlpha, alpha);
    gl.uniform4f(this.uTint, tint[0], tint[1], tint[2], tint[3]);
    gl.uniform2f(this.uExtraOffset, extraX, extraY);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, gp.tex);
    gl.bindVertexArray(gp.vao);
    gl.drawElements(gl.TRIANGLES, gp.mesh.indices.length, gl.UNSIGNED_SHORT, 0);
  }

  private writeStencil(gp: GpuPart, refVal: number): void {
    const gl = this.gl;
    gl.enable(gl.STENCIL_TEST);
    gl.stencilMask(0xff);
    gl.stencilFunc(gl.ALWAYS, refVal, 0xff);
    gl.stencilOp(gl.KEEP, gl.KEEP, gl.REPLACE);
    gl.colorMask(false, false, false, false);
    this.drawMeshTextured(gp, 1.0, 2);
    gl.colorMask(true, true, true, true);
    gl.stencilMask(0x00);
    gl.disable(gl.STENCIL_TEST);
  }

  private drawClipped(gp: GpuPart, refVal: number, alpha: number, mode = 0, tint: [number, number, number, number] = [0, 0, 0, 1], extraX = 0, extraY = 0): void {
    const gl = this.gl;
    gl.enable(gl.STENCIL_TEST);
    gl.stencilMask(0x00);
    gl.stencilFunc(gl.EQUAL, refVal, 0xff);
    gl.stencilOp(gl.KEEP, gl.KEEP, gl.KEEP);
    this.drawMeshTextured(gp, alpha, mode, tint, extraX, extraY);
    gl.disable(gl.STENCIL_TEST);
  }

  private drawWireframe(gp: GpuPart, color: [number, number, number, number]): void {
    const gl = this.gl;
    gl.uniform1i(this.uMode, 1);
    gl.uniform4f(this.uTint, color[0], color[1], color[2], color[3]);
    gl.uniform2f(this.uExtraOffset, 0, 0);
    gl.bindVertexArray(gp.wireVao);
    gl.drawElements(gl.LINES, gp.mesh.wireIndices.length, gl.UNSIGNED_SHORT, 0);
  }

  render(
    params: RigParams,
    phys: PhysicsOutputs,
    fk: FrameKinematics,
    flags: RenderFlags,
    view: { zoom: number; panX: number; panY: number },
  ): void {
    if (this.disposed || this.gpuParts.length === 0) return;
    const gl = this.gl;
    const canvas = gl.canvas as HTMLCanvasElement;

    // 1. Deform all 84 ArtMeshes in JS & stream dynamic vertex buffers to GPU
    const meshes = this.gpuParts.map((gp) => gp.mesh);
    deformAllMeshes(meshes, this.rig.anchors, params, phys, fk, flags.explode);
    for (let i = 0; i < this.gpuParts.length; i++) {
      const gp = this.gpuParts[i];
      gl.bindBuffer(gl.ARRAY_BUFFER, gp.posBuf);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, gp.mesh.deformedPos);
    }

    // 2. Clear color + hardware stencil buffer
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.stencilMask(0xff);
    gl.clearColor(0, 0, 0, 0);
    gl.clearStencil(0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.STENCIL_BUFFER_BIT);

    gl.useProgram(this.prog);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.uniform1i(this.uTex, 0);
    gl.uniform2f(this.uCanvasSize, this.rig.canvas.width, this.rig.canvas.height);
    gl.uniform2f(this.uViewportSize, canvas.width, canvas.height);
    gl.uniform1f(this.uZoom, view.zoom);
    gl.uniform2f(this.uPan, view.panX * (window.devicePixelRatio || 1), view.panY * (window.devicePixelRatio || 1));

    const isVisible = (id: string): boolean => {
      if (flags.soloId) return id === flags.soloId;
      return !flags.hiddenIds.has(id);
    };

    const useStencils = !flags.soloId && flags.explode < 0.01;
    const openAlphaR = clamp((fk.effEyeROpen - 0.12) / 0.22, 0, 1);
    const closedAlphaR = clamp((0.30 - fk.effEyeROpen) / 0.22, 0, 1);
    const openAlphaL = clamp((fk.effEyeLOpen - 0.12) / 0.22, 0, 1);
    const closedAlphaL = clamp((0.30 - fk.effEyeLOpen) / 0.22, 0, 1);

    // 3. Draw all 84 layers in exact zIndex order with hardware Stencil passes!
    const drawnForWire: GpuPart[] = [];

    for (let i = 0; i < this.gpuParts.length; i++) {
      const gp = this.gpuParts[i];
      const id = gp.mesh.part.id;
      if (!isVisible(id)) continue;

      let alpha = gp.mesh.part.opacity;

      // Dynamic visibility & alpha overrides for modular arm/hand poses, plushie, eyes, starry, blush, and AIUEO mouth
      if (!flags.soloId) {
        if (id === 'plushie_mitu') {
          if (flags.rightArmPose !== 'hold_mitu' || !flags.showPlushie) continue;
        } else if (id === 'upper_arm_R' || id === 'forearm_R' || id === 'wrist_cuff_R' || id === 'hand_R') {
          if (flags.rightArmPose !== 'hold_mitu') continue;
        } else if (id === 'arm_R_peace_sleeve' || id === 'hand_R_peace') {
          if (flags.rightArmPose !== 'peace') continue;
        } else if (id === 'arm_R_thumbsup_sleeve' || id === 'hand_R_thumbsup') {
          if (flags.rightArmPose !== 'thumbsup') continue;
        } else if (id === 'upper_arm_L' || id === 'forearm_L' || id === 'wrist_cuff_L' || id === 'hand_L') {
          if (flags.leftArmPose !== 'relaxed') continue;
        } else if (id === 'arm_L_wave_sleeve' || id === 'hand_L_wave') {
          if (flags.leftArmPose !== 'wave') continue;
        } else if (id === 'arm_L_point_sleeve' || id === 'hand_L_point') {
          if (flags.leftArmPose !== 'point') continue;
        } else if (id === 'cheek_blush') {
          alpha = clamp(params.Blush, 0, 1);
          if (alpha < 0.01) continue;
        } else if (id.startsWith('eye_R_')) {
          const sub = id.slice(6);
          if (sub === 'closed') { alpha = closedAlphaR; if (alpha < 0.01) continue; }
          else if (sub === 'starry') { alpha = openAlphaR * params.StarryEye; if (alpha < 0.01) continue; }
          else { alpha = openAlphaR; if (alpha < 0.01) continue; }
        } else if (id.startsWith('eye_L_')) {
          const sub = id.slice(6);
          if (sub === 'closed') { alpha = closedAlphaL; if (alpha < 0.01) continue; }
          else if (sub === 'starry') { alpha = openAlphaL * params.StarryEye; if (alpha < 0.01) continue; }
          else { alpha = openAlphaL; if (alpha < 0.01) continue; }
        } else if (id.startsWith('mouth_')) {
          const m = fk.activeMouth;
          const matches =
            (m === 'A' && id.startsWith('mouth_A_')) ||
            (m === 'I' && id.startsWith('mouth_I_')) ||
            (m === 'U' && id === 'mouth_U') ||
            (m === 'E' && id.startsWith('mouth_E_')) ||
            (m === 'O' && id === 'mouth_O') ||
            (m === 'smile' && id === 'mouth_smile') ||
            (m === 'cat' && id === 'mouth_cat') ||
            (m === 'closed' && id === 'mouth_closed');
          if (!matches) continue;
          alpha = 1.0;
        } else if (id === 'brow_R' || id === 'brow_L') {
          // Drawn beneath bangs first (full crispness), then translucent over bangs later!
          alpha = flags.translucentBrows ? 0.68 : 1.0;
        }
      }

      // === Hardware Stencil Routing ===
      if (useStencils && id === 'neck_skin') {
        this.drawMeshTextured(gp, alpha);
        this.writeStencil(gp, 4);
      } else if (useStencils && id === 'neck_shadow') {
        this.drawClipped(gp, 4, alpha);
      } else if (useStencils && id === 'face_base') {
        this.drawMeshTextured(gp, alpha);
        this.writeStencil(gp, 5);
        // Dynamic Bangs Forehead Cast Shadow (u_mode == 3) clipped strictly to upper forehead on face_base!
        if (flags.bangsShadow) {
          const shX = params.AngleX * 0.08 + 1.0;
          const shY = 2.8;
          const shTint: [number, number, number, number] = [0.46, 0.36, 0.44, 1.0];
          for (const bid of ['hair_bangs_R', 'hair_bangs_L', 'hair_bangs_center']) {
            const bgp = this.partMap.get(bid);
            if (bgp && isVisible(bid)) {
              this.drawClipped(bgp, 5, 0.09, 3, shTint, shX, shY);
            }
          }
        }
      } else if (useStencils && id === 'cheek_blush') {
        this.drawClipped(gp, 5, alpha);
      } else if (useStencils && id === 'eye_R_sclera') {
        this.drawMeshTextured(gp, alpha);
        this.writeStencil(gp, 1);
      } else if (useStencils && (id === 'eye_R_iris' || id === 'eye_R_highlight_sub' || id === 'eye_R_highlight_main' || id === 'eye_R_starry')) {
        this.drawClipped(gp, 1, alpha);
      } else if (useStencils && id === 'eye_L_sclera') {
        this.drawMeshTextured(gp, alpha);
        this.writeStencil(gp, 2);
      } else if (useStencils && (id === 'eye_L_iris' || id === 'eye_L_highlight_sub' || id === 'eye_L_highlight_main' || id === 'eye_L_starry')) {
        this.drawClipped(gp, 2, alpha);
      } else if (useStencils && (id === 'mouth_A_cavity' || id === 'mouth_E_cavity')) {
        this.drawMeshTextured(gp, alpha);
        this.writeStencil(gp, 3);
      } else if (useStencils && (id === 'mouth_A_tongue' || id === 'mouth_A_teeth' || id === 'mouth_E_tongue' || id === 'mouth_E_teeth')) {
        this.drawClipped(gp, 3, alpha);
      } else {
        this.drawMeshTextured(gp, alpha);
      }

      drawnForWire.push(gp);
    }

    // 4. Authentic Anime Pass: 透眼 (Translucent Upper Lashes Over Bangs @ 28% alpha)
    if (!flags.soloId && flags.translucentLashes && flags.explode < 0.01) {
      const upR = this.partMap.get('eye_R_lashes_upper');
      const upL = this.partMap.get('eye_L_lashes_upper');
      if (upR && isVisible('eye_R_lashes_upper') && openAlphaR > 0.05) {
        this.drawMeshTextured(upR, 0.28 * openAlphaR);
      }
      if (upL && isVisible('eye_L_lashes_upper') && openAlphaL > 0.05) {
        this.drawMeshTextured(upL, 0.28 * openAlphaL);
      }
    }

    // 5. Optional Live 84-Layer Deformed ArtMesh Wireframe Overlay (`u_mode == 1`)
    if (flags.wireframe) {
      gl.disable(gl.STENCIL_TEST);
      for (const gp of drawnForWire) {
        const g = gp.mesh.part.group;
        let col: [number, number, number, number] = [0.0, 0.88, 0.96, 0.36];
        if (g.includes('Eye') || g.includes('Mouth') || g.includes('Face')) {
          col = [1.0, 0.45, 0.10, 0.58];
        } else if (g.includes('Arms')) {
          col = [0.35, 0.96, 0.45, 0.48];
        } else if (g.includes('Hair')) {
          col = [0.75, 0.52, 1.0, 0.35];
        }
        this.drawWireframe(gp, col);
      }
    }

    gl.bindVertexArray(null);
  }

  dispose(): void {
    this.disposed = true;
    const gl = this.gl;
    for (const gp of this.gpuParts) {
      gl.deleteTexture(gp.tex);
      gl.deleteBuffer(gp.posBuf);
      gl.deleteBuffer(gp.uvBuf);
      gl.deleteBuffer(gp.idxBuf);
      gl.deleteBuffer(gp.wireBuf);
      gl.deleteVertexArray(gp.vao);
      gl.deleteVertexArray(gp.wireVao);
    }
    this.gpuParts = [];
    this.partMap.clear();
    gl.deleteProgram(this.prog);
  }
}
