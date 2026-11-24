// ----------------------------------------------------------------------
// Knowledge Sphere — cena three.js.
//
// Um único THREE.Points (todas as partículas) + um LineSegments (conexões).
// Filtros, busca e seleção NÃO recriam nada: só reescrevem o atributo de
// intensidade (`aInt`) e a geometria das linhas. A cena é descartada inteira
// (geometrias, materiais, renderer, controles e listeners) em `dispose()`.
// ----------------------------------------------------------------------

import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { Papel, RAIO_ESFERA, type Esfera } from "./modelo";

const VERT = /* glsl */ `
  attribute float aTamanho;
  attribute float aBrilho;
  attribute float aFase;
  attribute float aInt;
  uniform float uTempo;
  uniform float uPx;
  uniform float uDist;
  varying float vBrilho;
  varying float vNucleo;
  void main() {
    float resp = sin(uTempo * 0.9 + aFase * 6.2831853);
    vec3 p = position + normalize(position + vec3(0.0001)) * resp * 0.06;
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;
    float i = clamp(aInt, 0.0, 1.8);
    float tam = aTamanho * (0.7 + 0.3 * i) * (1.0 + 0.1 * resp);
    gl_PointSize = aInt <= 0.0 ? 0.0 : tam * uPx / max(0.5, -mv.z);
    // Profundidade relativa ao alvo da câmera: o lado de trás da esfera fica
    // mais apagado — dá volume sem depender do zoom.
    float prof = smoothstep(uDist + 12.0, uDist - 12.0, -mv.z);
    vBrilho = aBrilho * i * (0.4 + 0.6 * prof) * (0.85 + 0.15 * resp);
    vNucleo = smoothstep(1.5, 3.0, aTamanho);
  }
`;

const FRAG = /* glsl */ `
  uniform vec3 uHalo;
  uniform vec3 uMiolo;
  varying float vBrilho;
  varying float vNucleo;
  void main() {
    vec2 c = gl_PointCoord - 0.5;
    float d = length(c) * 2.0;
    if (d > 1.0) discard;
    float miolo = smoothstep(0.5, 0.05, d);
    float halo = pow(1.0 - d, 1.6);
    vec3 cor = mix(uHalo, uMiolo, miolo * (0.75 + 0.25 * vNucleo));
    float a = min(1.0, (halo * 0.9 + miolo) * vBrilho * 1.5);
    gl_FragColor = vec4(cor * a, a);
  }
`;

/**
 * Converte qualquer cor CSS (as do tema vêm em `oklch(...)`, que o
 * THREE.Color não entende) para RGB 0–1 deixando o navegador resolver.
 */
let ctxCor: CanvasRenderingContext2D | null = null;
export function corCss(css: string, fallback = "#f43f5e"): THREE.Color {
  try {
    ctxCor ??= document.createElement("canvas").getContext("2d", {
      willReadFrequently: true,
    });
    if (!ctxCor) return new THREE.Color(fallback);
    ctxCor.canvas.width = ctxCor.canvas.height = 1;
    ctxCor.clearRect(0, 0, 1, 1);
    ctxCor.fillStyle = fallback;
    ctxCor.fillStyle = css;
    ctxCor.fillRect(0, 0, 1, 1);
    const [r, g, b] = ctxCor.getImageData(0, 0, 1, 1).data;
    return new THREE.Color().setRGB(r / 255, g / 255, b / 255, THREE.SRGBColorSpace);
  } catch {
    return new THREE.Color(fallback);
  }
}

export interface PaletaEsfera {
  /** Halo das partículas (tom principal). */
  halo: string;
  /** Miolo das partículas (tom claro, quase branco). */
  miolo: string;
  /** Conexões. */
  linha: string;
}

export interface Alvo {
  /** Índice da partícula. */
  i: number;
  x: number;
  y: number;
}

export interface CallbacksCena {
  onHover: (alvo: Alvo | null) => void;
  onClique: (alvo: Alvo | null) => void;
  /** Chamado a cada quadro, depois do render — para posicionar rótulos HTML. */
  onQuadro?: () => void;
}

export class CenaEsfera {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;
  private controls: OrbitControls;
  private pontos: THREE.Points | null = null;
  private geo: THREE.BufferGeometry | null = null;
  private mat: THREE.ShaderMaterial;
  private linhas: THREE.LineSegments;
  private linhasGeo = new THREE.BufferGeometry();
  private linhasMat: THREE.LineBasicMaterial;
  private esfera: Esfera | null = null;
  private intens: Float32Array | null = null;
  private raf = 0;
  private relogio = new THREE.Clock();
  private ro: ResizeObserver;
  private tween: {
    de: { pos: THREE.Vector3; alvo: THREE.Vector3 };
    para: { pos: THREE.Vector3; alvo: THREE.Vector3 };
    t0: number;
    dur: number;
  } | null = null;
  private retomarGiro = 0;
  private ponteiro = { x: 0, y: 0, dentro: false, sujo: false };
  private baixo: { x: number; y: number } | null = null;
  private hoverAtual = -1;
  private v = new THREE.Vector3();
  private dispostos = false;

  constructor(
    private host: HTMLElement,
    private cb: CallbacksCena,
  ) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setClearColor(0x000000, 0);
    const el = this.renderer.domElement;
    el.style.position = "absolute";
    el.style.inset = "0";
    el.style.width = "100%";
    el.style.height = "100%";
    el.style.touchAction = "none";
    host.appendChild(el);

    this.camera = new THREE.PerspectiveCamera(45, 1, 0.1, 400);
    this.camera.position.set(0, 4, 32);

    this.controls = new OrbitControls(this.camera, el);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.enablePan = false;
    this.controls.minDistance = 3;
    this.controls.maxDistance = 70;
    this.controls.rotateSpeed = 0.6;
    this.controls.zoomSpeed = 0.8;
    this.controls.autoRotate = true;
    this.controls.autoRotateSpeed = 0.35;
    this.controls.addEventListener("start", this.aoInteragir);

    this.mat = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      uniforms: {
        uTempo: { value: 0 },
        uPx: { value: 120 },
        uDist: { value: 32 },
        // Cor única: definida por setCores() a partir da cor primária do tema.
        uHalo: { value: new THREE.Color("#f43f5e") },
        uMiolo: { value: new THREE.Color("#fff1f2") },
      },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    this.linhasMat = new THREE.LineBasicMaterial({
      color: new THREE.Color("#fda4af"),
      transparent: true,
      opacity: 0.12,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.linhas = new THREE.LineSegments(this.linhasGeo, this.linhasMat);
    this.scene.add(this.linhas);

    el.addEventListener("pointermove", this.aoMover);
    el.addEventListener("pointerleave", this.aoSair);
    el.addEventListener("pointerdown", this.aoBaixar);
    el.addEventListener("pointerup", this.aoSoltar);
    document.addEventListener("visibilitychange", this.aoVisibilidade);

    this.ro = new ResizeObserver(() => this.redimensionar());
    this.ro.observe(host);
    this.redimensionar();
    this.raf = requestAnimationFrame(this.quadro);
  }

  // ---- Dados ----

  setEsfera(esfera: Esfera) {
    this.esfera = esfera;
    if (this.pontos) {
      this.scene.remove(this.pontos);
      this.geo?.dispose();
    }
    const p = esfera.particulas;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(p.posicao, 3));
    geo.setAttribute("aTamanho", new THREE.BufferAttribute(p.tamanho, 1));
    geo.setAttribute("aBrilho", new THREE.BufferAttribute(p.brilho, 1));
    geo.setAttribute("aFase", new THREE.BufferAttribute(p.fase, 1));
    this.intens = new Float32Array(p.total).fill(1);
    const attr = new THREE.BufferAttribute(this.intens, 1);
    attr.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute("aInt", attr);
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), RAIO_ESFERA * 1.3);
    this.geo = geo;
    this.pontos = new THREE.Points(geo, this.mat);
    this.pontos.frustumCulled = false;
    this.scene.add(this.pontos);
  }

  /** Cor única da esfera — segue a cor primária do tema. */
  setCores(p: PaletaEsfera) {
    (this.mat.uniforms.uHalo as { value: THREE.Color }).value.copy(corCss(p.halo));
    (this.mat.uniforms.uMiolo as { value: THREE.Color }).value.copy(
      corCss(p.miolo, "#fff1f2"),
    );
    this.linhasMat.color.copy(corCss(p.linha));
  }

  setIntensidades(v: Float32Array) {
    if (!this.geo || !this.intens || v.length !== this.intens.length) return;
    this.intens.set(v);
    (this.geo.getAttribute("aInt") as THREE.BufferAttribute).needsUpdate = true;
  }

  /** Conexões a desenhar (índices em esfera.conexoes); `forte` = há foco. */
  setConexoes(idx: number[], forte: boolean) {
    const e = this.esfera;
    if (!e) return;
    const pos = new Float32Array(idx.length * 6);
    idx.forEach((k, j) => {
      const c = e.conexoes[k];
      const a = e.clusters[c.a].centro;
      const b = e.clusters[c.b].centro;
      pos.set([a[0], a[1], a[2], b[0], b[1], b[2]], j * 6);
    });
    this.linhasGeo.dispose();
    this.linhasGeo = new THREE.BufferGeometry();
    this.linhasGeo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    this.linhas.geometry = this.linhasGeo;
    this.linhasMat.opacity = forte ? 0.45 : 0.12;
  }

  // ---- Câmera ----

  /** Voa até um ponto (cluster) ou de volta à visão geral (null). */
  focar(centro: [number, number, number] | null, raio = 1) {
    const alvo = centro ? new THREE.Vector3(...centro) : new THREE.Vector3();
    let pos: THREE.Vector3;
    if (centro) {
      const dir = alvo.clone().normalize();
      pos = alvo.clone().add(dir.multiplyScalar(Math.max(6, raio * 6 + 3)));
    } else {
      const dir = this.camera.position.clone().sub(this.controls.target).normalize();
      pos = dir.multiplyScalar(32);
    }
    this.tween = {
      de: { pos: this.camera.position.clone(), alvo: this.controls.target.clone() },
      para: { pos, alvo },
      t0: performance.now(),
      dur: 900,
    };
    this.controls.autoRotate = !centro;
  }

  /** Projeta um ponto de mundo em pixels do host (null se atrás da câmera). */
  projetar(p: [number, number, number]): { x: number; y: number } | null {
    this.v.set(p[0], p[1], p[2]).project(this.camera);
    if (this.v.z > 1) return null;
    const w = this.host.clientWidth;
    const h = this.host.clientHeight;
    return { x: (this.v.x * 0.5 + 0.5) * w, y: (-this.v.y * 0.5 + 0.5) * h };
  }

  /** A partícula está no hemisfério voltado para a câmera? (rótulos) */
  deFrente(p: [number, number, number]): boolean {
    this.v.set(p[0], p[1], p[2]);
    const cam = this.camera.position;
    const alvo = this.controls.target;
    // Vetor do alvo para a câmera vs. vetor do alvo para o ponto.
    const dx = cam.x - alvo.x, dy = cam.y - alvo.y, dz = cam.z - alvo.z;
    const px = this.v.x - alvo.x, py = this.v.y - alvo.y, pz = this.v.z - alvo.z;
    return dx * px + dy * py + dz * pz > -2;
  }

  // ---- Loop ----

  private quadro = () => {
    this.raf = requestAnimationFrame(this.quadro);
    if (document.hidden) return;
    const agora = performance.now();
    if (this.tween) {
      const t = Math.min(1, (agora - this.tween.t0) / this.tween.dur);
      const k = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
      this.camera.position.lerpVectors(this.tween.de.pos, this.tween.para.pos, k);
      this.controls.target.lerpVectors(this.tween.de.alvo, this.tween.para.alvo, k);
      if (t >= 1) this.tween = null;
    }
    if (this.retomarGiro && agora > this.retomarGiro) {
      this.retomarGiro = 0;
      if (this.controls.target.lengthSq() < 0.01) this.controls.autoRotate = true;
    }
    this.controls.update();
    (this.mat.uniforms.uTempo as { value: number }).value = this.relogio.getElapsedTime();
    (this.mat.uniforms.uDist as { value: number }).value =
      this.camera.position.distanceTo(this.controls.target);
    if (this.ponteiro.sujo) {
      this.ponteiro.sujo = false;
      this.atualizarHover();
    }
    this.renderer.render(this.scene, this.camera);
    this.cb.onQuadro?.();
  };

  private redimensionar() {
    const w = this.host.clientWidth || 1;
    const h = this.host.clientHeight || 1;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    // Em retrato o campo de visão horizontal manda: sem isto a esfera sai
    // cortada nas laterais do celular.
    const base = 45;
    this.camera.fov =
      w < h
        ? Math.min(
            95,
            (2 * Math.atan(Math.tan((base * Math.PI) / 360) / this.camera.aspect) * 180) /
              Math.PI,
          )
        : base;
    this.camera.updateProjectionMatrix();
    // Escala de tamanho do ponto: proporcional à altura do viewport.
    (this.mat.uniforms.uPx as { value: number }).value =
      (h / 2.4) *
      this.renderer.getPixelRatio() *
      // Acompanha o fov: em retrato as partículas encolhem junto com a esfera.
      (Math.tan((base * Math.PI) / 360) /
        Math.tan((this.camera.fov * Math.PI) / 360));
  }

  // ---- Picking em espaço de tela (respeita o tamanho de cada partícula) ----

  private pegar(mx: number, my: number): Alvo | null {
    const e = this.esfera;
    const int = this.intens;
    if (!e || !int) return null;
    const p = e.particulas;
    const w = this.host.clientWidth;
    const h = this.host.clientHeight;
    const pr = this.renderer.getPixelRatio();
    const uPx = (this.mat.uniforms.uPx as { value: number }).value / pr;
    // Os pontos estão na origem do mundo: model-view = view.
    const mv = this.camera.matrixWorldInverse;
    let melhor: Alvo | null = null;
    let melhorScore = Infinity;
    const v = this.v;
    for (let i = 0; i < p.total; i++) {
      if (int[i] <= 0 || p.papel[i] === Papel.Casca) continue;
      v.set(p.posicao[i * 3], p.posicao[i * 3 + 1], p.posicao[i * 3 + 2]);
      v.applyMatrix4(mv);
      const z = -v.z;
      if (z <= 0.5) continue;
      v.applyMatrix4(this.camera.projectionMatrix);
      const sx = (v.x * 0.5 + 0.5) * w;
      const sy = (-v.y * 0.5 + 0.5) * h;
      const raioPx = Math.max(5, (p.tamanho[i] * uPx) / z / 2);
      const d = Math.hypot(sx - mx, sy - my);
      if (d > raioPx) continue;
      // Núcleo ganha prioridade; entre iguais, o mais próximo do cursor e da câmera.
      const score = d / raioPx + z * 0.01 - (p.papel[i] === Papel.Nucleo ? 0.5 : 0);
      if (score < melhorScore) {
        melhorScore = score;
        melhor = { i, x: sx, y: sy };
      }
    }
    return melhor;
  }

  private atualizarHover() {
    if (!this.ponteiro.dentro) return;
    const a = this.pegar(this.ponteiro.x, this.ponteiro.y);
    const i = a?.i ?? -1;
    this.renderer.domElement.style.cursor = a ? "pointer" : "grab";
    if (i === this.hoverAtual && !a) return;
    this.hoverAtual = i;
    this.cb.onHover(a);
  }

  private pos(e: PointerEvent) {
    const r = this.host.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }

  private aoMover = (e: PointerEvent) => {
    const p = this.pos(e);
    this.ponteiro = { ...p, dentro: true, sujo: !this.baixo };
  };
  private aoSair = () => {
    this.ponteiro.dentro = false;
    this.hoverAtual = -1;
    this.cb.onHover(null);
  };
  private aoBaixar = (e: PointerEvent) => {
    this.baixo = this.pos(e);
  };
  private aoSoltar = (e: PointerEvent) => {
    const b = this.baixo;
    this.baixo = null;
    if (!b) return;
    const p = this.pos(e);
    // Arrastou para girar: não é clique.
    if (Math.hypot(p.x - b.x, p.y - b.y) > 5) return;
    this.cb.onClique(this.pegar(p.x, p.y));
  };
  private aoInteragir = () => {
    this.tween = null;
    this.controls.autoRotate = false;
    this.retomarGiro = performance.now() + 8000;
  };
  private aoVisibilidade = () => {
    // Evita um salto no tempo do shader ao voltar para a aba.
    if (!document.hidden) this.relogio.getDelta();
  };

  dispose() {
    if (this.dispostos) return;
    this.dispostos = true;
    cancelAnimationFrame(this.raf);
    this.ro.disconnect();
    const el = this.renderer.domElement;
    el.removeEventListener("pointermove", this.aoMover);
    el.removeEventListener("pointerleave", this.aoSair);
    el.removeEventListener("pointerdown", this.aoBaixar);
    el.removeEventListener("pointerup", this.aoSoltar);
    document.removeEventListener("visibilitychange", this.aoVisibilidade);
    this.controls.removeEventListener("start", this.aoInteragir);
    this.controls.dispose();
    this.geo?.dispose();
    this.linhasGeo.dispose();
    this.mat.dispose();
    this.linhasMat.dispose();
    this.renderer.dispose();
    // Libera o contexto WebGL na hora — trocar de modo várias vezes não acumula.
    this.renderer.forceContextLoss();
    el.remove();
  }
}
