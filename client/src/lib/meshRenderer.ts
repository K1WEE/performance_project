import type { SurfaceGeometry } from '@shared/surfaceMapping';

export type MeshSource = HTMLImageElement | HTMLVideoElement;

interface MeshGl {
  canvas: HTMLCanvasElement;
  gl: WebGLRenderingContext;
  position: WebGLBuffer;
  uv: WebGLBuffer;
  index: WebGLBuffer;
  maxTexture: number;
  textures: Map<MeshSource, WebGLTexture>;
}

const VERTEX = `
attribute vec2 aPosition;
attribute vec2 aUv;
varying vec2 vUv;
void main() {
  vUv = aUv;
  gl_Position = vec4(aPosition.x * 2.0 - 1.0, 1.0 - aPosition.y * 2.0, 0.0, 1.0);
}`;
const FRAGMENT = `
precision mediump float;
varying vec2 vUv;
uniform sampler2D uTexture;
void main() { gl_FragColor = texture2D(uTexture, vUv); }`;

/**
 * One WebGL context serves every warped surface on the page and is copied to each surface's own
 * canvas. Browsers drop the oldest context past ~16, which would blank a surface mid-show.
 */
let shared: MeshGl | null = null;

function createMeshGl(): MeshGl | null {
  const canvas = document.createElement('canvas');
  const gl = canvas.getContext('webgl', { alpha: true, antialias: true, premultipliedAlpha: true });
  if (!gl) return null;
  const program = gl.createProgram()!;
  for (const [type, source] of [
    [gl.VERTEX_SHADER, VERTEX],
    [gl.FRAGMENT_SHADER, FRAGMENT],
  ] as const) {
    const shader = gl.createShader(type)!;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null;
  gl.useProgram(program);

  const position = gl.createBuffer()!;
  const uv = gl.createBuffer()!;
  const index = gl.createBuffer()!;
  for (const [buffer, name] of [
    [position, 'aPosition'],
    [uv, 'aUv'],
  ] as const) {
    const location = gl.getAttribLocation(program, name);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.enableVertexAttribArray(location);
    gl.vertexAttribPointer(location, 2, gl.FLOAT, false, 0, 0);
  }
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, index);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);

  canvas.addEventListener('webglcontextlost', () => {
    shared = null; // the next draw builds a new context and uploads the textures again
  });
  return {
    canvas, gl, position, uv, index,
    maxTexture: gl.getParameter(gl.MAX_TEXTURE_SIZE) as number,
    textures: new Map(),
  };
}

function sourceSize(source: MeshSource): { width: number; height: number } {
  return source instanceof HTMLVideoElement
    ? { width: source.videoWidth, height: source.videoHeight }
    : { width: source.naturalWidth, height: source.naturalHeight };
}

function upload(mesh: MeshGl, source: MeshSource): void {
  const { gl, maxTexture } = mesh;
  const { width, height } = sourceSize(source);
  const scale = Math.min(1, maxTexture / Math.max(width, height));
  let pixels: TexImageSource = source;
  if (scale < 1) {
    const smaller = document.createElement('canvas');
    smaller.width = Math.floor(width * scale);
    smaller.height = Math.floor(height * scale);
    smaller.getContext('2d')!.drawImage(source, 0, 0, smaller.width, smaller.height);
    pixels = smaller;
  }
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
}

/** Draws a warped image or the current video frame, replacing the target's content. */
export function drawMesh(target: HTMLCanvasElement, source: MeshSource, geometry: SurfaceGeometry): void {
  const { width, height } = target;
  const size = sourceSize(source);
  if (width === 0 || height === 0 || size.width === 0 || size.height === 0) return;
  shared ??= createMeshGl();
  const context = target.getContext('2d');
  if (!shared || !context) return;
  const { canvas, gl, textures } = shared;

  // Grow only: resizing between surfaces of different sizes would reallocate on every draw.
  if (canvas.width < width) canvas.width = width;
  if (canvas.height < height) canvas.height = height;
  gl.viewport(0, 0, width, height);
  gl.clearColor(0, 0, 0, 0);
  gl.clear(gl.COLOR_BUFFER_BIT);

  let texture = textures.get(source);
  if (!texture) {
    texture = gl.createTexture()!;
    textures.set(source, texture);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    upload(shared, source);
  } else {
    gl.bindTexture(gl.TEXTURE_2D, texture);
    if (source instanceof HTMLVideoElement) upload(shared, source);
  }

  gl.bindBuffer(gl.ARRAY_BUFFER, shared.position);
  gl.bufferData(gl.ARRAY_BUFFER, geometry.positions, gl.DYNAMIC_DRAW);
  gl.bindBuffer(gl.ARRAY_BUFFER, shared.uv);
  gl.bufferData(gl.ARRAY_BUFFER, geometry.uvs, gl.DYNAMIC_DRAW);
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, geometry.indices, gl.DYNAMIC_DRAW);
  gl.drawElements(gl.TRIANGLES, geometry.indices.length, gl.UNSIGNED_SHORT, 0);

  context.clearRect(0, 0, width, height);
  // WebGL's viewport starts at the bottom-left of the shared canvas.
  context.drawImage(canvas, 0, canvas.height - height, width, height, 0, 0, width, height);
}

/** Frees the texture of a removed image/video. */
export function releaseMeshSource(source: MeshSource): void {
  const texture = shared?.textures.get(source);
  if (!shared || !texture) return;
  shared.gl.deleteTexture(texture);
  shared.textures.delete(source);
}
