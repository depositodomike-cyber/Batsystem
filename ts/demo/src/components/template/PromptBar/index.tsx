// Barra "Pergunte ao seu Repositório" — portada do Oracle/Confi (a barra de
// prompt de public/index.html + app.js). Substitui a busca no header do oracle.
// Seletor de fonte (Memória/Web/Auto), anexo de texto, ditado por voz (Web
// Speech API) e envio ao assistente — a resposta aparece no painel da bolinha,
// no canto inferior direito (ver src/components/template/Assistente).
import { useEffect, useRef, useState } from "react";
import {
  PlusIcon,
  MicrophoneIcon,
  ArrowUpIcon,
  XMarkIcon,
  PaperClipIcon,
} from "@heroicons/react/24/outline";
import { useHotkeys } from "react-hotkeys-hook";
import { toast } from "sonner";
import clsx from "clsx";

import { type ModoBusca } from "@/services/api/prompt";
import { MemoriaTextarea } from "@/components/shared/MemoriaMentions";
import { useTranslation } from "react-i18next";
import { useAssistente } from "@/app/contexts/assistente/context";
import { EVENTO_ESCUTA, getEscutaAtiva, getTtsAtivo } from "@/utils/oraclePrefs";
import { falar, pararFala } from "@/utils/falar";
import { useWakeWord } from "./useWakeWord";
import { useDuckingSpotify } from "./useDuckingSpotify";
import type { OrigemPedido } from "@/services/api/orquestrador";
import { pararDesktopApi } from "@/services/api/desktop";
import { decidirEnvio } from "@/services/api/desktop-comandos";
import { useLocation, useNavigate } from "react-router";
import { detectarIntencao } from "@/app/pages/ceo/resumo-matinal/intencao";
import {
  EVENTO_RESPOSTA_FALADA,
  briefingAtivo,
  contextoDoBriefing,
  pedirBriefing,
} from "@/app/pages/ceo/resumo-matinal/sessao";

import { ehDesktop } from "@/utils/desktop";
import { ReconhecimentoGravado } from "@/utils/ditadoGravado";

// ----------------------------------------------------------------------

const ACEITA_ANEXO = ".txt,.md,.csv,.json,.log,.markdown,text/*";
/** Pedido dito depois da palavra de ativação: fica visível este tanto antes de ir. */
const ESPERA_ENVIO_VOZ_MS = 2000;

// Tipo mínimo da Web Speech API (não faz parte do lib DOM padrão).
type SpeechResult = ArrayLike<{ transcript: string }> & { isFinal: boolean };
type SpeechRecognitionLike = {
  lang: string;
  maxAlternatives?: number;
  interimResults: boolean;
  continuous: boolean;
  onresult:
    | ((e: { resultIndex: number; results: ArrayLike<SpeechResult> }) => void)
    | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
};
type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

/** Bipe curto de "ouvindo" ao detectar a palavra de ativação. */
function bipe() {
  try {
    const Ctx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    const osc = ctx.createOscillator();
    const ganho = ctx.createGain();
    osc.type = "sine";
    osc.frequency.value = 880;
    ganho.gain.setValueAtTime(0.0001, ctx.currentTime);
    ganho.gain.exponentialRampToValueAtTime(0.15, ctx.currentTime + 0.02);
    ganho.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.18);
    osc.connect(ganho).connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.2);
    osc.onended = () => void ctx.close();
  } catch {
    /* sem áudio: o aviso visual basta */
  }
}

// ----------------------------------------------------------------------

export function PromptBar() {
  const { t, i18n } = useTranslation();
  const { perguntar, loading, expandido, status: statusAssistente } = useAssistente();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  // A fonte é sempre decidida pela IA (repositório ou web): não há seletor.
  const modo: ModoBusca = "auto";
  const [value, setValue] = useState("");
  const [arquivo, setArquivo] = useState<File | null>(null);
  const [status, setStatus] = useState<{ msg: string; cls: "" | "ok" | "err" }>({
    msg: "",
    cls: "",
  });
  const [listening, setListening] = useState(false);

  const inputRef = useRef<HTMLTextAreaElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const statusTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Ditado aberto pela palavra de ativação: ao terminar, envia sozinho.
  const ditadoPorPalavraRef = useRef(false);
  /** O texto atual do campo veio do ditado (vale para a resposta falada). */
  const textoPorVozRef = useRef(false);
  /** Limite de tempo do ditado aberto pela palavra de ativação. */
  const ditadoLimiteRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const ditadoTextoRef = useRef("");
  // Outras transcrições do último ditado: o servidor escolhe a que forma um
  // comando com um app que existe no computador ("firma" × "figma").
  const alternativasRef = useRef<string[]>([]);
  // Envio adiado do pedido falado (2 s para ver o que foi entendido e cancelar).
  const [envioPendente, setEnvioPendente] = useState(false);
  const envioTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Os handlers do ditado e o timer guardam a versão de `enviar` da hora em
  // que foram criados; o ref aponta sempre para a atual.
  const enviarRef = useRef<(texto?: string, origem?: OrigemPedido) => Promise<void>>(async () => undefined);
  // Música do Spotify baixa enquanto a conversa por voz acontece.
  const duck = useDuckingSpotify();

  // --- Ativação por voz (Configurações › Voz) ---
  const [escuta, setEscuta] = useState(getEscutaAtiva);
  useEffect(() => {
    const atualizar = (e: Event) =>
      setEscuta(Boolean((e as CustomEvent<boolean>).detail));
    window.addEventListener(EVENTO_ESCUTA, atualizar);
    return () => window.removeEventListener(EVENTO_ESCUTA, atualizar);
  }, []);

  // ⌘K / "/" foca a barra (herda o atalho da antiga busca).
  //
  // Só focamos se a barra estiver realmente visível: abaixo de `lg` o header a
  // esconde por CSS e mostra a lupa no lugar, e `offsetParent === null` é o
  // jeito de perguntar isso ao próprio CSS — usar os breakpoints em JS aqui
  // divergiria da media query, porque eles medem `window.innerWidth`.
  const focarBarra = () => {
    const el = inputRef.current;
    if (el && el.offsetParent !== null) el.focus();
  };

  // Desligados com o assistente ampliado: focar esta barra jogaria o cursor
  // atrás do backdrop. `mod+k` tem enableOnFormTags, então dispararia até de
  // dentro do textarea do painel.
  useHotkeys("mod+k", focarBarra, {
    enableOnFormTags: true,
    preventDefault: true,
    enabled: !expandido,
  });
  useHotkeys("/", focarBarra, {
    preventDefault: true,
    enabled: !expandido,
  });

  useEffect(() => {
    return () => {
      if (statusTimer.current) clearTimeout(statusTimer.current);
      if (ditadoLimiteRef.current) clearTimeout(ditadoLimiteRef.current);
      if (envioTimerRef.current) clearTimeout(envioTimerRef.current);
      recognitionRef.current?.stop();
    };
  }, []);

  const flashStatus = (msg: string, cls: "" | "ok" | "err" = "", auto = false) => {
    if (statusTimer.current) clearTimeout(statusTimer.current);
    setStatus({ msg, cls });
    if (auto) {
      statusTimer.current = setTimeout(() => setStatus({ msg: "", cls: "" }), 4000);
    }
  };

  /** Mostra o pedido falado e envia depois de ESPERA_ENVIO_VOZ_MS, se não cancelarem. */
  const agendarEnvioVoz = (texto: string) => {
    if (envioTimerRef.current) clearTimeout(envioTimerRef.current);
    setValue(texto);
    setEnvioPendente(true);
    duck.manter();
    envioTimerRef.current = setTimeout(() => {
      envioTimerRef.current = null;
      setEnvioPendente(false);
      // Veio da palavra de ativação: o servidor trata ações no computador
      // com mais cautela (SR-06b), porque áudio de terceiros também ativa.
      void enviarRef.current(texto, "voz_ativacao");
    }, ESPERA_ENVIO_VOZ_MS);
  };

  /** Cancela o envio adiado; o texto fica na barra para editar. */
  const cancelarEnvioVoz = (aviso = true) => {
    if (!envioTimerRef.current) return;
    clearTimeout(envioTimerRef.current);
    envioTimerRef.current = null;
    setEnvioPendente(false);
    if (aviso) {
      flashStatus("Envio cancelado. Edite e aperte Enter para enviar.", "", true);
      duck.restaurar();
    }
  };

  useHotkeys("esc", () => cancelarEnvioVoz(), {
    enabled: envioPendente,
    enableOnFormTags: true,
    preventDefault: true,
  });

  const limparAnexo = () => {
    setArquivo(null);
    if (fileRef.current) fileRef.current.value = "";
  };

  // --- Ditado por voz (Web Speech API) ---
  const toggleMic = () => {
    // Clicar no microfone também cala a resposta falada.
    pararFala();
    if (listening) {
      recognitionRef.current?.stop();
      return;
    }
    duck.abaixar();
    iniciarDitado(false);
  };

  /**
   * Abre o ditado. `porPalavra`: veio da palavra de ativação — o texto ditado
   * substitui o campo e é enviado sozinho quando a pessoa para de falar.
   */
  const iniciarDitado = (porPalavra: boolean) => {
    pararFala();
    const w = window as unknown as {
      SpeechRecognition?: SpeechRecognitionCtor;
      webkitSpeechRecognition?: SpeechRecognitionCtor;
    };
    // Oracle Desktop: o Web Speech não funciona no Electron; grava e transcreve na API.
    const Ctor: SpeechRecognitionCtor | undefined = ehDesktop()
      ? (ReconhecimentoGravado as unknown as SpeechRecognitionCtor)
      : w.SpeechRecognition || w.webkitSpeechRecognition;
    if (!Ctor) {
      toast.error("Ditado por voz não é suportado neste navegador.");
      return;
    }
    const rec = new Ctor();
    rec.lang = i18n.language?.startsWith("en") ? "en-US" : "pt-BR";
    rec.interimResults = true;
    rec.continuous = false;
    rec.maxAlternatives = 5;
    rec.onresult = (e) => {
      let interim = "";
      let final = "";
      const outras: string[] = [];
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i];
        const txt = r[0]?.transcript ?? "";
        if (r.isFinal) {
          final += txt;
          for (let k = 1; k < r.length; k++) {
            const alt = r[k]?.transcript?.trim();
            if (alt) outras.push(alt);
          }
        } else interim += txt;
      }
      if (final) {
        textoPorVozRef.current = true;
        const prefixo = ditadoPorPalavraRef.current ? ditadoTextoRef.current : value;
        alternativasRef.current = outras.map((a) => ((prefixo ? prefixo.trimEnd() + " " : "") + a).trim()).slice(0, 5);
        if (ditadoPorPalavraRef.current) {
          ditadoTextoRef.current = (
            ditadoTextoRef.current +
            " " +
            final.trim()
          ).trim();
          setValue(ditadoTextoRef.current);
          // A pergunta terminou: fecha o microfone do ditado já. Só uma nova
          // palavra de ativação abre outro.
          rec.stop();
        } else {
          setValue((v) => (v ? v.trimEnd() + " " : "") + final.trim());
        }
        flashStatus("");
      } else if (interim) {
        flashStatus("🎙 " + interim);
      }
    };
    rec.onerror = () => setListening(false);
    rec.onend = () => {
      if (ditadoLimiteRef.current) {
        clearTimeout(ditadoLimiteRef.current);
        ditadoLimiteRef.current = null;
      }
      setListening(false);
      recognitionRef.current = null;
      setStatus((s) => (s.msg.startsWith("🎙") ? { msg: "", cls: "" } : s));
      inputRef.current?.focus();
      if (ditadoPorPalavraRef.current) {
        ditadoPorPalavraRef.current = false;
        const texto = ditadoTextoRef.current.trim();
        ditadoTextoRef.current = "";
        if (texto) agendarEnvioVoz(texto);
        else {
          flashStatus("Não ouvi a pergunta. Diga a palavra de novo.", "", true);
          duck.restaurar();
        }
      }
    };
    ditadoPorPalavraRef.current = porPalavra;
    ditadoTextoRef.current = "";
    if (porPalavra) {
      setValue("");
      flashStatus("🎙 Ouvindo… pode perguntar");
    }
    recognitionRef.current = rec;
    setListening(true);
    rec.start();
    // Segurança: o ditado aberto pela palavra nunca fica aberto indefinidamente.
    if (porPalavra) {
      ditadoLimiteRef.current = setTimeout(() => rec.stop(), 15000);
    }
  };

  // Abaixo de `lg` o header esconde a barra por CSS (o componente continua
  // montado): aí a escuta desliga, em vez de ouvir sem ninguém ver o ditado.
  const [barraVisivel, setBarraVisivel] = useState(true);
  useEffect(() => {
    const checar = () => setBarraVisivel(inputRef.current?.offsetParent != null);
    checar();
    window.addEventListener("resize", checar);
    return () => window.removeEventListener("resize", checar);
  }, []);

  const wake = useWakeWord({
    ativo: escuta && barraVisivel,
    // Pausa enquanto o ditado do navegador usa o microfone e enquanto o
    // pedido falado espera os 2 s. Continua ativa durante a busca para
    // "Oracle, pare tudo" funcionar no meio de uma execução (GB-03) — exceto
    // enquanto o próprio Oracle fala a resposta (useWakeWord fica surdo).
    pausado: listening || envioPendente,
    onDetect: () => {
      if (recognitionRef.current) return;
      duck.abaixar();
      bipe();
      iniciarDitado(true);
    },
  });

  // Fechar o painel do assistente interrompe a resposta falada.
  useEffect(() => {
    if (statusAssistente === "closed") pararFala();
  }, [statusAssistente]);

  // Avisa uma vez quando a ativação por voz falha (chave, arquivos, permissão).
  useEffect(() => {
    if (wake.estado === "erro" && wake.erro) toast.error(wake.erro);
  }, [wake.estado, wake.erro]);

  // --- Enviar (pergunta de topo: abre o painel do assistente) ---
  // A conversa em si (e o follow-up) vive no contexto do assistente; aqui só
  // coletamos a pergunta e refletimos o resultado na linha de status da barra.
  const enviar = async (textoDitado?: string, origemDitado?: OrigemPedido) => {
    // Enter/clique durante a espera: envia já (sem esperar o timer).
    cancelarEnvioVoz(false);
    const texto = (textoDitado ?? value).trim();
    // "Oracle, pare tudo" passa ANTES do bloqueio de `loading` (GB-03): é
    // justamente durante uma execução que a pessoa precisa parar.
    const decisao = decidirEnvio(texto, loading);
    if (decisao === "ignorar") {
      duck.restaurar();
      return;
    }
    if (listening) recognitionRef.current?.stop();
    pararFala();
    const porVoz = textoDitado !== undefined || textoPorVozRef.current;
    const origem: OrigemPedido = origemDitado ?? (porVoz ? "voz" : "texto");
    const alternativas = porVoz ? alternativasRef.current : [];
    alternativasRef.current = [];
    textoPorVozRef.current = false;

    // Interrompe as ações no computador na hora, sem passar pela IA (SR-31).
    if (decisao === "parar") {
      duck.restaurar();
      setValue("");
      flashStatus("⏹ parando tudo…");
      try {
        const r = await pararDesktopApi();
        flashStatus(`⏹ tudo parado (${r.dispositivos} computador(es))`, "ok", true);
      } catch {
        flashStatus("✕ não consegui parar pelo servidor — use \"Parar tudo\" na bandeja", "err");
      }
      return;
    }

    // "Oracle, bom dia" (e variações): abre o Resumo Matinal em vez de
    // virar uma pergunta comum. Por voz, o briefing também é falado.
    const intencao = detectarIntencao(texto, { briefingAtivo: briefingAtivo() });
    if (intencao) {
      // A trilha do bom dia assume o volume: devolve o da pessoa antes.
      await duck.restaurarJa();
      setValue("");
      if (inputRef.current) inputRef.current.style.height = "auto";
      const naPagina = pathname.endsWith("/resumo-matinal");
      if (intencao.tipo === "continuar") {
        pedirBriefing({ acao: "continuar" });
      } else if (naPagina) {
        pedirBriefing({ acao: "iniciar", periodo: intencao.periodo, ouvir: porVoz });
      } else {
        const produto = pathname.split("/").filter(Boolean)[0] || "oracle";
        navigate(
          `/${produto}/resumo-matinal?periodo=${intencao.periodo}${porVoz ? "&ouvir=1" : ""}`,
        );
      }
      flashStatus("☀ abrindo o Resumo Matinal", "ok", true);
      return;
    }
    // Pergunta durante o briefing: vai com o briefing como contexto.
    const contextoBriefing = contextoDoBriefing();

    flashStatus(arquivo ? "lendo anexo e buscando…" : t("chrome.routing"));
    duck.manter();

    const r = await perguntar({
      texto,
      modo,
      arquivo,
      ...(contextoBriefing ? { contexto: contextoBriefing } : {}),
      origem,
      ...(alternativas.length ? { alternativas } : {}),
    });

    if (!r.ok) {
      duck.restaurar();
      flashStatus("✕ " + (r.erro || t("chrome.searchError")), "err");
      return;
    }

    setValue("");
    if (inputRef.current) inputRef.current.style.height = "auto";
    limparAnexo();
    // Resposta falada: só para perguntas feitas por voz (Configurações › Voz).
    // Avisa o Resumo Matinal quando a resposta terminou (oferece continuar).
    const avisarFim = () => {
      duck.restaurar();
      if (contextoBriefing) window.dispatchEvent(new Event(EVENTO_RESPOSTA_FALADA));
    };
    if (porVoz && r.resposta && getTtsAtivo()) {
      void falar(r.resposta, {
        idioma: i18n.language?.startsWith("en") ? "en-US" : "pt-BR",
        onFim: avisarFim,
      });
    } else {
      avisarFim();
    }
    flashStatus(
      r.origem === "web" ? "↗ respondido via web" : "◈ respondido pelo Repositório",
      "ok",
      true,
    );
  };
  enviarRef.current = enviar;

  return (
    <div className="relative w-full">
      <input
        ref={fileRef}
        type="file"
        accept={ACEITA_ANEXO}
        hidden
        onChange={(e) => setArquivo(e.target.files?.[0] ?? null)}
      />

      <div className="flex items-stretch">
        {/* Barra de busca */}
        <div className="dark:border-dark-500 dark:bg-dark-700 focus-within:border-primary-500/60 flex min-w-0 flex-1 items-end gap-1 rounded-lg border border-gray-200 bg-gray-100/70 px-1.5 py-1 transition-colors">
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            title="Anexar arquivo à pergunta"
            className="bg-primary-500/10 text-primary-600 dark:text-primary-400 dark:hover:bg-primary-400/20 hover:bg-primary-500/20 grid size-7 shrink-0 place-items-center rounded-lg transition-colors"
          >
            <PlusIcon className="size-4" />
          </button>
          <button
            type="button"
            onClick={toggleMic}
            title={
              listening
                ? "Parar ditado"
                : wake.estado === "escutando"
                  ? `Ditar por voz · ou diga “${wake.rotulo}”`
                  : wake.estado === "carregando"
                    ? "Ditar por voz · preparando a ativação por voz…"
                    : wake.estado === "erro"
                      ? `Ditar por voz · ativação por voz indisponível: ${wake.erro}`
                      : "Ditar por voz"
            }
            className={clsx(
              "relative grid size-7 shrink-0 place-items-center rounded-lg transition-colors",
              listening
                ? "from-primary-600 to-primary-400 animate-pulse bg-gradient-to-br text-white"
                : "bg-primary-500/10 text-primary-600 dark:text-primary-400 dark:hover:bg-primary-400/20 hover:bg-primary-500/20",
            )}
          >
            <MicrophoneIcon className="size-4" />
            {/* Indicador da ativação por voz: o microfone está aberto,
                esperando a palavra (detecção local). */}
            {!listening && wake.estado !== "desligado" && (
              <span
                aria-hidden
                className={clsx(
                  "absolute -top-0.5 -right-0.5 size-2 rounded-full ring-2 ring-white dark:ring-dark-700",
                  wake.estado === "escutando" && "animate-pulse bg-emerald-500",
                  wake.estado === "carregando" && "bg-amber-400",
                  wake.estado === "pausado" && "bg-gray-400",
                  wake.estado === "erro" && "bg-red-500",
                )}
              />
            )}
          </button>
          <MemoriaTextarea
            ref={inputRef}
            rows={1}
            value={value}
            placeholder={t("chrome.promptPlaceholder")}
            onChange={(e) => {
              // Digitar durante a espera = a pessoa quer corrigir: não envia sozinho.
              cancelarEnvioVoz(false);
              textoPorVozRef.current = false;
              setValue(e.target.value);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                void enviar();
              }
            }}
            className="dark:text-dark-100 dark:placeholder:text-dark-300 h-7 max-h-7 min-w-0 flex-1 resize-none self-center bg-transparent px-1 py-1 text-sm text-gray-800 outline-none placeholder:text-gray-400"
          />
          <button
            type="button"
            onClick={() => void enviar()}
            disabled={loading || !value.trim()}
            title="Buscar"
            className="from-primary-600 to-primary-400 grid size-7 shrink-0 place-items-center rounded-lg bg-gradient-to-br text-white transition-opacity disabled:opacity-40"
          >
            <ArrowUpIcon className="size-4" />
          </button>
        </div>
      </div>

      {/* Chip do anexo e linha de status, empilhados abaixo da barra. Antes o
          chip ficava em -top-8, dentro de um header sticky de 65px — ou seja,
          acima do viewport e nunca visível. */}
      {/* Pedido falado aguardando envio: dá para ver o que foi entendido e cancelar. */}
      {envioPendente && (
        <div className="dark:border-dark-500 dark:bg-dark-700 absolute top-full left-0 z-10 mt-1 flex max-w-full items-center gap-2 overflow-hidden rounded-md border border-gray-200 bg-white px-2 py-1 shadow-sm">
          <span className="text-primary-600 dark:text-primary-400 text-tiny">
            Enviando em 2s · Esc cancela
          </span>
          <button
            type="button"
            onClick={() => cancelarEnvioVoz()}
            className="dark:text-dark-200 text-tiny font-medium text-gray-600 underline hover:text-red-500"
          >
            Cancelar
          </button>
          <span
            aria-hidden
            className="bg-primary-500 absolute bottom-0 left-0 h-0.5 w-full origin-left"
            style={{ animation: `oracle-contagem ${ESPERA_ENVIO_VOZ_MS}ms linear forwards` }}
          />
          <style>{"@keyframes oracle-contagem { from { transform: scaleX(1) } to { transform: scaleX(0) } }"}</style>
        </div>
      )}

      {!envioPendente && (arquivo || status.msg) && (
        <div className="absolute top-full left-0 mt-1 flex max-w-full flex-col items-start gap-1">
          {arquivo && (
            <div className="dark:border-dark-500 dark:bg-dark-700 flex max-w-full items-center gap-1.5 rounded-md border border-gray-200 bg-white px-2 py-1 shadow-sm">
              <PaperClipIcon className="text-primary-500 size-3.5 shrink-0" />
              <span className="text-primary-600 dark:text-primary-400 max-w-[240px] truncate text-tiny">
                {arquivo.name}
              </span>
              <button
                onClick={limparAnexo}
                title="Remover anexo"
                className="dark:text-dark-300 shrink-0 text-gray-400 hover:text-red-500"
              >
                <XMarkIcon className="size-3.5" />
              </button>
            </div>
          )}

          {status.msg && (
            <div
              className={clsx(
                "max-w-full truncate text-tiny",
                status.cls === "err"
                  ? "text-red-500"
                  : status.cls === "ok"
                    ? "text-emerald-500"
                    : "text-primary-600 dark:text-primary-400",
              )}
            >
              {status.msg}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
