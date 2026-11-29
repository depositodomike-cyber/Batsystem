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
  // Onda de busca: 0 = desligada (visual idêntico ao normal), 1 = plena.
  uniform float uOnda;
  uniform float uTempoOnda;
  uniform float uRaio;
  varying float vBrilho;
  varying float vNucleo;
  varying float vOnda;
  // Uma frente esférica que nasce no centro e se expande até a casca,
  // apagando-se ao chegar. Devolve a força (0–1) na distância r.
  float frente(float r, float fase) {
    float alcance = uRaio * 1.35;
    float u = fract(uTempoOnda * 0.32 + fase);
    float d = r - u * alcance;
    // Forte até passar da casca (onde vive a maior parte das partículas);
    // some só depois dela, para a próxima frente renascer no centro.
    float vida = smoothstep(0.0, 0.06, u) * smoothstep(1.0, 0.78, u);
    return exp(-d * d * 0.7) * vida;
  }
  void main() {
    float resp = sin(uTempo * 0.9 + aFase * 6.2831853);
    vec3 dir = normalize(position + vec3(0.0001));
    float r = length(position);
    // Três frentes defasadas: sempre há uma onda passando enquanto a IA busca.
    float onda = uOnda * clamp(
      frente(r, 0.0) + frente(r, 0.3333) + frente(r, 0.6667), 0.0, 1.0);
    // Cintilação por partícula para a frente não parecer uma casca rígida.
    onda *= 0.75 + 0.25 * sin(uTempo * 7.0 + aFase * 40.0);
    vec3 p = position + dir * (resp * 0.06 + onda * 0.45);
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;
    float i = clamp(aInt, 0.0, 1.8);
    float tam = aTamanho * (0.7 + 0.3 * i) * (1.0 + 0.1 * resp) * (1.0 + 0.5 * onda);
    gl_PointSize = aInt <= 0.0 ? 0.0 : tam * uPx / max(0.5, -mv.z);
    // Profundidade relativa ao alvo da câmera: o lado de trás da esfera fica
    // mais apagado — dá volume sem depender do zoom.
    float prof = smoothstep(uDist + 12.0, uDist - 12.0, -mv.z);
    vBrilho = aBrilho * i * (0.4 + 0.6 * prof) * (0.85 + 0.15 * resp) * (1.0 + 2.4 * onda);
    vNucleo = smoothstep(1.5, 3.0, aTamanho);
    vOnda = onda;
  }
`;

const FRAG = /* glsl */ `
  uniform vec3 uHalo;
  uniform vec3 uMiolo;
  varying float vBrilho;
  varying float vNucleo;
  varying float vOnda;
  void main() {
    vec2 c = gl_PointCoord - 0.5;
    float d = length(c) * 2.0;
    if (d > 1.0) discard;
    float miolo = smoothstep(0.5, 0.05, d);
    float halo = pow(1.0 - d, 1.6);
    vec3 cor = mix(uHalo, uMiolo, miolo * (0.75 + 0.25 * vNucleo));
    // Na crista da onda a partícula esquenta em direção ao miolo (mesma cor do tema).
    cor = mix(cor, uMiolo, vOnda * 0.45);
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
  /** Onda de busca: alvo (liga/desliga) e nível atual, suavizado por quadro. */
  private ondaAlvo = 0;
  private ondaNivel = 0;
  private ondaTempo = 0;
  private ultimoQuadro = 0;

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
        uOnda: { value: 0 },
        uTempoOnda: { value: 0 },
        uRaio: { value: RAIO_ESFERA },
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

  /**
   * Liga/desliga a onda que percorre a esfera enquanto a IA consulta o
   * Repositório. Entra e sai em fade; desligada, o shader fica idêntico ao
   * visual normal (uOnda = 0).
   */
  setBuscando(ativo: boolean) {
    if (ativo && this.ondaNivel < 0.01) this.ondaTempo = 0; // primeira frente nasce no centro
    this.ondaAlvo = ativo ? 1 : 0;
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
    // Onda de busca: fade de ~0,5 s para entrar e ~1 s para sair; o relógio
    // dela só anda enquanto está visível (a frente não "pula" ao religar).
    const dt = Math.min(0.1, this.ultimoQuadro ? (agora - this.ultimoQuadro) / 1000 : 0);
    this.ultimoQuadro = agora;
    const vel = this.ondaAlvo > this.ondaNivel ? 2 : 1;
    this.ondaNivel += Math.sign(this.ondaAlvo - this.ondaNivel) *
      Math.min(Math.abs(this.ondaAlvo - this.ondaNivel), dt * vel);
    if (this.ondaNivel > 0) this.ondaTempo += dt;
    (this.mat.uniforms.uOnda as { value: number }).value =
      this.ondaNivel * this.ondaNivel * (3 - 2 * this.ondaNivel);
    (this.mat.uniforms.uTempoOnda as { value: number }).value = this.ondaTempo;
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
