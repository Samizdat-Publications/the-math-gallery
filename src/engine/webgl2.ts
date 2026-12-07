export interface WebGL2PassOptions {
  fragmentShader: string;
  vertexShader?: string;
}

const DEFAULT_VERTEX_SHADER = `#version 300 es
precision highp float;
out vec2 vUv;
void main() {
  vec2 pos = vec2(
    float((gl_VertexID & 1) << 2) - 1.0,
    float((gl_VertexID & 2) << 1) - 1.0
  );
  vUv = pos * 0.5 + 0.5;
  gl_Position = vec4(pos, 0.0, 1.0);
}
`;

export function compileShader(
  gl: WebGL2RenderingContext,
  type: number,
  source: string
): WebGLShader {
  const shader = gl.createShader(type);
  if (!shader) {
    throw new Error('Unable to allocate WebGL2 shader');
  }
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const info = gl.getShaderInfoLog(shader) ?? 'Unknown shader error';
    gl.deleteShader(shader);
    throw new Error(`WebGL2 shader compile failed:\n${info}`);
  }
  return shader;
}

export function createProgram(
  gl: WebGL2RenderingContext,
  vertexSource: string,
  fragmentSource: string
): WebGLProgram {
  const vs = compileShader(gl, gl.VERTEX_SHADER, vertexSource);
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, fragmentSource);
  const program = gl.createProgram();
  if (!program) {
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    throw new Error('Unable to allocate WebGL2 program');
  }
  gl.attachShader(program, vs);
  gl.attachShader(program, fs);
  gl.linkProgram(program);
  gl.deleteShader(vs);
  gl.deleteShader(fs);

  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    const info = gl.getProgramInfoLog(program) ?? 'Unknown link error';
    gl.deleteProgram(program);
    throw new Error(`WebGL2 program link failed:\n${info}`);
  }
  return program;
}

export class WebGL2FullscreenPass {
  public readonly gl: WebGL2RenderingContext;
  public readonly program: WebGLProgram;
  private readonly vao: WebGLVertexArrayObject | null;
  private readonly uniformCache = new Map<string, WebGLUniformLocation | null>();

  constructor(canvas: HTMLCanvasElement, options: WebGL2PassOptions) {
    const gl = canvas.getContext('webgl2', {
      alpha: false,
      antialias: false,
      depth: false,
      stencil: false,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: false,
    });
    if (!gl) {
      throw new Error('WebGL2 is required for this exhibit.');
    }
    this.gl = gl;
    this.program = createProgram(
      gl,
      options.vertexShader ?? DEFAULT_VERTEX_SHADER,
      options.fragmentShader
    );
    this.vao = gl.createVertexArray();
  }

  public getUniform(name: string): WebGLUniformLocation | null {
    if (!this.uniformCache.has(name)) {
      this.uniformCache.set(name, this.gl.getUniformLocation(this.program, name));
    }
    return this.uniformCache.get(name) ?? null;
  }

  public resizeToDisplaySize(maxDpr = 2): { width: number; height: number; dpr: number } {
    const canvas = this.gl.canvas as HTMLCanvasElement;
    const dpr = Math.min(window.devicePixelRatio || 1, maxDpr);
    const width = Math.max(1, Math.round(canvas.clientWidth * dpr));
    const height = Math.max(1, Math.round(canvas.clientHeight * dpr));
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    this.gl.viewport(0, 0, width, height);
    return { width, height, dpr };
  }

  public use(): void {
    this.gl.useProgram(this.program);
    this.gl.bindVertexArray(this.vao);
  }

  public draw(): void {
    this.gl.drawArrays(this.gl.TRIANGLES, 0, 3);
  }

  public dispose(): void {
    this.gl.deleteProgram(this.program);
    if (this.vao) {
      this.gl.deleteVertexArray(this.vao);
    }
  }
}

export interface PingPongBuffer {
  readTexture: WebGLTexture;
  writeFramebuffer: WebGLFramebuffer;
  swap: () => void;
  dispose: () => void;
  isFloat: boolean;
}

export function createPingPongFBO(
  gl: WebGL2RenderingContext,
  width: number,
  height: number,
  initialData?: Float32Array
): PingPongBuffer {
  const extFloat = gl.getExtension('EXT_color_buffer_float');
  const extHalfFloat = gl.getExtension('EXT_color_buffer_half_float');
  const useFloat = Boolean(extFloat);
  const useHalfFloat = !useFloat && Boolean(extHalfFloat);
  gl.getExtension('OES_texture_float_linear');

  const internalFormat = useFloat
    ? gl.RGBA32F
    : useHalfFloat
      ? gl.RGBA16F
      : gl.RGBA8;
  const type = useFloat
    ? gl.FLOAT
    : useHalfFloat
      ? gl.HALF_FLOAT
      : gl.UNSIGNED_BYTE;
  const filter = useFloat || useHalfFloat ? gl.LINEAR : gl.LINEAR;

  const textures: WebGLTexture[] = [];
  const framebuffers: WebGLFramebuffer[] = [];

  for (let i = 0; i < 2; i++) {
    const tex = gl.createTexture();
    const fb = gl.createFramebuffer();
    if (!tex || !fb) {
      throw new Error('Failed to allocate ping-pong texture or framebuffer');
    }
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);

    if (useFloat && initialData) {
      gl.texImage2D(gl.TEXTURE_2D, 0, internalFormat, width, height, 0, gl.RGBA, type, initialData);
    } else if (!useFloat && !useHalfFloat && initialData) {
      const byteData = new Uint8Array(initialData.length);
      for (let k = 0; k < initialData.length; k++) {
        byteData[k] = Math.max(0, Math.min(255, Math.round(initialData[k] * 255)));
      }
      gl.texImage2D(gl.TEXTURE_2D, 0, internalFormat, width, height, 0, gl.RGBA, type, byteData);
    } else {
      gl.texImage2D(gl.TEXTURE_2D, 0, internalFormat, width, height, 0, gl.RGBA, type, null);
    }

    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);

    textures.push(tex);
    framebuffers.push(fb);
  }

  gl.bindTexture(gl.TEXTURE_2D, null);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);

  let readIndex = 0;

  return {
    get readTexture() {
      return textures[readIndex];
    },
    get writeFramebuffer() {
      return framebuffers[1 - readIndex];
    },
    swap() {
      readIndex = 1 - readIndex;
    },
    dispose() {
      textures.forEach((t) => gl.deleteTexture(t));
      framebuffers.forEach((f) => gl.deleteFramebuffer(f));
    },
    isFloat: useFloat || useHalfFloat,
  };
}
