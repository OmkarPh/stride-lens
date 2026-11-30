import { MercatorCoordinate, type CustomLayerInterface, type CustomRenderMethodInput, type Map } from 'maplibre-gl';

export interface Route3DTrack {
  lon: ArrayLike<number>;
  lat: ArrayLike<number>;
  ele?: ArrayLike<number>;
  dist: ArrayLike<number>;
}

const VERT_SRC = `
attribute vec3 a_pos;
attribute vec3 a_prev;
attribute vec3 a_next;
attribute float a_side;

uniform mat4 u_matrix;
uniform vec2 u_viewport;
uniform mediump float u_widthPx;

varying mediump float v_side;

void main() {
  v_side = a_side;
  vec4 curr = u_matrix * vec4(a_pos, 1.0);
  vec4 prev = u_matrix * vec4(a_prev, 1.0);
  vec4 next = u_matrix * vec4(a_next, 1.0);

  vec2 currS = (curr.xy / max(0.0001, curr.w)) * u_viewport * 0.5;
  vec2 prevS = (prev.xy / max(0.0001, prev.w)) * u_viewport * 0.5;
  vec2 nextS = (next.xy / max(0.0001, next.w)) * u_viewport * 0.5;

  vec2 d1 = currS - prevS;
  vec2 d2 = nextS - currS;
  float l1 = length(d1);
  float l2 = length(d2);
  vec2 dir = vec2(1.0, 0.0);
  if (l1 > 0.001 && l2 > 0.001) {
    dir = normalize(d1 / l1 + d2 / l2);
  } else if (l2 > 0.001) {
    dir = d2 / l2;
  } else if (l1 > 0.001) {
    dir = d1 / l1;
  }
  vec2 normal = vec2(-dir.y, dir.x);
  vec2 offsetNdc = (normal * a_side * u_widthPx) / u_viewport;
  gl_Position = vec4(curr.xy + offsetNdc * curr.w, curr.z, curr.w);
}
`;

const FRAG_SRC = `
precision mediump float;
uniform vec4 u_color;
uniform float u_widthPx;
varying float v_side;
void main() {
  float distFromEdgePx = (1.0 - abs(v_side)) * (u_widthPx * 0.5);
  float aa = smoothstep(0.0, 1.0, distFromEdgePx);
  float alpha = u_color.a * aa;
  gl_FragColor = vec4(u_color.rgb * alpha, alpha);
}
`;

const STRIDE = 10;

function hexToRgba(hex: string): [number, number, number, number] {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return [1, 0.353, 0.122, 1];
  const n = parseInt(m[1], 16);
  return [((n >> 16) & 0xff) / 255, ((n >> 8) & 0xff) / 255, (n & 0xff) / 255, 1];
}

function compileShader(gl: WebGLRenderingContext, type: number, src: string): WebGLShader {
  const s = gl.createShader(type)!;
  gl.shaderSource(s, src);
  gl.compileShader(s);
  return s;
}

/**
 * Static-elevation 3D WebGL route ribbon.
 * All vertex heights are computed once up front from `track.ele * exaggeration` (never re-queried
 * during playback), bypassing MapLibre's terrain-drape FBO so colors stay 100% vibrant on mobile.
 */
export class Route3DLayer implements CustomLayerInterface {
  readonly id = 'route-3d';
  readonly type = 'custom' as const;
  readonly renderingMode = '3d' as const;

  private map: Map | null = null;
  private program: WebGLProgram | null = null;
  private vbo: WebGLBuffer | null = null;

  private pts: Array<{ lon: number; lat: number; ele: number; dist: number }> = [];
  private exaggeration = 1;
  private totalDist = 0;
  private progress = 0;
  private accent: [number, number, number, number] = [1, 0.353, 0.122, 1];
  private origin: [number, number, number] = [0, 0, 0];
  private shiftedMatrix = new Float32Array(16);
  private vertexData = new Float32Array(0);
  private vertexCount = 0;
  private dirtyBuffer = false;

  setTrack(track: Route3DTrack, accentHex: string, exaggeration = 1) {
    const n = track.lon.length;
    const step = Math.max(1, Math.floor(n / 1500));
    this.pts = [];
    for (let i = 0; i < n; i += step) {
      this.pts.push({
        lon: track.lon[i],
        lat: track.lat[i],
        ele: track.ele ? track.ele[i] : 0,
        dist: track.dist[i],
      });
    }
    if ((n - 1) % step !== 0 && n > 0) {
      this.pts.push({
        lon: track.lon[n - 1],
        lat: track.lat[n - 1],
        ele: track.ele ? track.ele[n - 1] : 0,
        dist: track.dist[n - 1],
      });
    }
    this.totalDist = n > 0 ? track.dist[n - 1] : 0;
    this.exaggeration = exaggeration;
    this.accent = hexToRgba(accentHex);
    this.buildStaticVertices();
  }

  setExaggeration(exaggeration: number) {
    if (this.exaggeration === exaggeration) return;
    this.exaggeration = exaggeration;
    this.buildStaticVertices();
  }

  setAccent(accentHex: string) {
    this.accent = hexToRgba(accentHex);
  }

  setProgress(p: number) {
    this.progress = Math.max(0, Math.min(1, p));
  }

  private buildStaticVertices() {
    const m = this.pts.length;
    if (m < 2) {
      this.vertexCount = 0;
      this.vertexData = new Float32Array(0);
      this.dirtyBuffer = true;
      return;
    }
    const coords: Array<[number, number, number]> = new Array(m);
    for (let i = 0; i < m; i++) {
      const p = this.pts[i];
      const mc = MercatorCoordinate.fromLngLat([p.lon, p.lat], p.ele * this.exaggeration + 2.0);
      coords[i] = [mc.x, mc.y, mc.z];
    }
    const ox = coords[0][0];
    const oy = coords[0][1];
    const oz = coords[0][2];
    this.origin = [ox, oy, oz];
    const data = new Float32Array(m * 2 * STRIDE);
    for (let i = 0; i < m; i++) {
      const curr = coords[i];
      const prev = coords[Math.max(0, i - 1)];
      const next = coords[Math.min(m - 1, i + 1)];
      for (let s = 0; s < 2; s++) {
        const off = (i * 2 + s) * STRIDE;
        data[off] = curr[0] - ox;
        data[off + 1] = curr[1] - oy;
        data[off + 2] = curr[2] - oz;
        data[off + 3] = prev[0] - ox;
        data[off + 4] = prev[1] - oy;
        data[off + 5] = prev[2] - oz;
        data[off + 6] = next[0] - ox;
        data[off + 7] = next[1] - oy;
        data[off + 8] = next[2] - oz;
        data[off + 9] = s === 0 ? -1 : 1;
      }
    }
    this.vertexData = data;
    this.vertexCount = m * 2;
    this.dirtyBuffer = true;
  }

  onAdd(map: Map, gl: WebGLRenderingContext) {
    this.map = map;
    const vs = compileShader(gl, gl.VERTEX_SHADER, VERT_SRC);
    const fs = compileShader(gl, gl.FRAGMENT_SHADER, FRAG_SRC);
    const prog = gl.createProgram()!;
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      console.error('Route3DLayer shader link failed:', gl.getProgramInfoLog(prog));
    }
    this.program = prog;
    this.vbo = gl.createBuffer();
    if (this.pts.length >= 2) this.buildStaticVertices();
  }

  onRemove(_map: Map, gl: WebGLRenderingContext) {
    if (this.vbo) gl.deleteBuffer(this.vbo);
    if (this.program) gl.deleteProgram(this.program);
    this.vbo = null;
    this.program = null;
    this.map = null;
  }

  render(gl: WebGLRenderingContext, options: CustomRenderMethodInput) {
    if (!this.program || !this.vbo || this.vertexCount < 4 || this.progress <= 0) return;

    const gl2 = gl as WebGL2RenderingContext;
    if (typeof gl2.bindVertexArray === 'function') gl2.bindVertexArray(null);

    gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo);
    if (this.dirtyBuffer) {
      gl.bufferData(gl.ARRAY_BUFFER, this.vertexData, gl.STATIC_DRAW);
      this.dirtyBuffer = false;
    }

    let activePts = this.pts.length;
    if (this.progress < 1 && this.totalDist > 0) {
      const targetD = this.progress * this.totalDist;
      let lo = 0, hi = this.pts.length - 1;
      while (lo < hi) {
        const mid = (lo + hi + 1) >> 1;
        if (this.pts[mid].dist <= targetD) lo = mid;
        else hi = mid - 1;
      }
      activePts = lo + 1;
    }
    const drawCount = activePts * 2;
    if (drawCount < 4) return;

    gl.useProgram(this.program);
    const strideBytes = STRIDE * 4;
    const bindAttr = (name: string, size: number, offsetFloats: number) => {
      const loc = gl.getAttribLocation(this.program!, name);
      if (loc >= 0) {
        gl.enableVertexAttribArray(loc);
        gl.vertexAttribPointer(loc, size, gl.FLOAT, false, strideBytes, offsetFloats * 4);
      }
    };
    bindAttr('a_pos', 3, 0);
    bindAttr('a_prev', 3, 3);
    bindAttr('a_next', 3, 6);
    bindAttr('a_side', 1, 9);

    const m = options.defaultProjectionData.mainMatrix;
    const [ox, oy, oz] = this.origin;
    const sm = this.shiftedMatrix;
    for (let i = 0; i < 12; i++) sm[i] = m[i];
    sm[12] = m[12] + m[0] * ox + m[4] * oy + m[8] * oz;
    sm[13] = m[13] + m[1] * ox + m[5] * oy + m[9] * oz;
    sm[14] = m[14] + m[2] * ox + m[6] * oy + m[10] * oz;
    sm[15] = m[15] + m[3] * ox + m[7] * oy + m[11] * oz;
    gl.uniformMatrix4fv(gl.getUniformLocation(this.program, 'u_matrix'), false, sm);
    const canvas = gl.canvas;
    gl.uniform2f(gl.getUniformLocation(this.program, 'u_viewport'), canvas.width, canvas.height);

    const uWidth = gl.getUniformLocation(this.program, 'u_widthPx');
    const uColor = gl.getUniformLocation(this.program, 'u_color');

    gl.disable(gl.CULL_FACE);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.SCISSOR_TEST);
    gl.disable(gl.STENCIL_TEST);
    gl.depthMask(false);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

    const dprScale = Math.max(1, this.map?.getPixelRatio() ?? 1);
    const passes: Array<[number, [number, number, number, number]]> = [
      [11 * dprScale, [0.043, 0.051, 0.067, 1]],
      [7.5 * dprScale, this.accent],
    ];
    for (const [w, col] of passes) {
      gl.uniform1f(uWidth, w);
      gl.uniform4f(uColor, col[0], col[1], col[2], col[3]);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, drawCount);
    }

    gl.depthMask(true);
  }
}
