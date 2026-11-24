// ----------------------------------------------------------------------
// Agenda — Google Agenda dentro do Oracle.
//
// Mesmo desenho do Google Agenda (barra superior, lateral com "Criar",
// minicalendário e agendas, grade Dia/Semana/Mês/Programação), mostrando só
// as ações que a conexão permite: `GET …/capacidades` diz o que os escopos
// concedidos liberam (ver ts/api/src/conectores/agenda-capacidades.ts), e o
// servidor confere de novo a cada escrita. Os tokens ficam cifrados no
// servidor; cada evento pode ir ao Repositório como nota em "Reuniões".
// ----------------------------------------------------------------------

import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useLocation } from "react-router";
import { CalendarDaysIcon } from "@heroicons/react/24/outline";
import clsx from "clsx";
import { toast } from "sonner";

import { Page } from "@/components/shared/Page";
import { Button, Spinner } from "@/components/ui";
import { getCurrentProduct, getProductCodeFromPath } from "@/app/navigation/ceoOs";
import {
  ajustarAgendaNaListaApi,
  capacidadesAgendaApi,
  ehNaoConectado,
  listarCalendariosApi,
  listarEventosJanelaApi,
  mensagemDoErro,
  type AgendaCalendario,
  type AgendaEvento,
  type CapacidadesAgenda,
} from "@/services/api/googleConectores";
import { AgendaBarra } from "./agenda/AgendaBarra";
import { AgendaFormModal } from "./agenda/AgendaFormModal";
import { AgendaLateral } from "./agenda/AgendaLateral";
import { EventoDetalhe } from "./agenda/EventoDetalhe";
import { EventoFormModal } from "./agenda/EventoFormModal";
import { GradeHorarios } from "./agenda/GradeHorarios";
import { GradeMes } from "./agenda/GradeMes";
import { ListaAgenda } from "./agenda/ListaAgenda";
import { janelaDaVisao, navegar, tituloDaVisao, VISOES, type Visao } from "./agenda/datas";

const CHAVE_VISAO = "oracle.agenda.visao";
const CHAVE_OCULTAS = "oracle.agenda.ocultas";

function ler<T>(chave: string, padrao: T): T {
  try {
    const v = localStorage.getItem(chave);
    return v ? (JSON.parse(v) as T) : padrao;
  } catch {
    return padrao;
  }
}
function gravar(chave: string, valor: unknown): void {
  try {
    localStorage.setItem(chave, JSON.stringify(valor));
  } catch {
    // Armazenamento indisponível: a preferência só não persiste.
  }
}

type Base =
  | { tipo: "carregando" }
  | { tipo: "desconectado" }
  | { tipo: "erro"; msg: string }
  | { tipo: "ok"; capacidades: CapacidadesAgenda; calendarios: AgendaCalendario[] };

export default function Agenda() {
  const { pathname } = useLocation();
  const product = getCurrentProduct(pathname);
  const conectoresPath = `/${getProductCodeFromPath(pathname)}/conectores`;

  const [visao, setVisaoState] = useState<Visao>(() => {
    const v = ler<Visao>(CHAVE_VISAO, "semana");
    return VISOES.some((x) => x.id === v) ? v : "semana";
  });
  const [data, setData] = useState(() => new Date());
  const [lateral, setLateral] = useState(() => typeof window === "undefined" || window.innerWidth >= 1024);
  const [busca, setBusca] = useState("");
  const [base, setBase] = useState<Base>({ tipo: "carregando" });
  // `null` = ainda não escolhido: nasce das agendas desmarcadas no Google.
  const [ocultas, setOcultas] = useState<Set<string> | null>(() => {
    const salvas = ler<string[] | null>(CHAVE_OCULTAS, null);
    return salvas ? new Set(salvas) : null;
  });
  const [aberto, setAberto] = useState<{ evento: AgendaEvento; alvo: HTMLElement | null } | null>(null);
  const [formEvento, setFormEvento] = useState<
    { evento: AgendaEvento | null; inicial?: { inicio: Date; fim: Date; diaInteiro?: boolean } } | null
  >(null);
  const [formAgenda, setFormAgenda] = useState<{ agenda: AgendaCalendario | null } | null>(null);

  const setVisao = (v: Visao) => {
    setVisaoState(v);
    gravar(CHAVE_VISAO, v);
  };

  const carregarBase = useCallback(
    () =>
      capacidadesAgendaApi()
        .then((capacidades) =>
          capacidades.conectado
            ? listarCalendariosApi().then((calendarios) =>
                setBase({ tipo: "ok", capacidades, calendarios }),
              )
            : setBase({ tipo: "desconectado" }),
        )
        .catch((err) =>
          setBase(
            ehNaoConectado(err)
              ? { tipo: "desconectado" }
              : { tipo: "erro", msg: mensagemDoErro(err, "Não foi possível ler a agenda.") },
          ),
        ),
    [],
  );

  // Primeira carga: o estado já nasce "carregando".
  useEffect(() => {
    void carregarBase();
  }, [carregarBase]);

  const calendarios = useMemo(() => (base.tipo === "ok" ? base.calendarios : []), [base]);
  const ocultasEfetivas = useMemo(
    () => ocultas ?? new Set(calendarios.filter((c) => !c.selecionada).map((c) => c.id)),
    [ocultas, calendarios],
  );
  const visiveis = useMemo(
    () => calendarios.filter((c) => !ocultasEfetivas.has(c.id)).map((c) => c.id),
    [calendarios, ocultasEfetivas],
  );

  const janela = useMemo(() => janelaDaVisao(visao, data), [visao, data]);

  // Eventos da janela visível. A `chave` identifica o que está na tela:
  // enquanto a carga dela não chega, a barra mostra "carregando"; respostas
  // de uma janela antiga (navegação rápida) são descartadas.
  const [recarga, setRecarga] = useState(0);
  const chave = `${janela.inicio.getTime()}|${janela.fim.getTime()}|${visiveis.join(",")}|${recarga}`;
  const [carga, setCarga] = useState<{ chave: string; eventos: AgendaEvento[]; conta: string | null }>({
    chave: "",
    eventos: [],
    conta: null,
  });
  const pronto = base.tipo === "ok" && visiveis.length > 0;

  useEffect(() => {
    if (!pronto) return;
    let vivo = true;
    listarEventosJanelaApi(janela.inicio, janela.fim, visiveis)
      .then((r) => {
        if (vivo) setCarga({ chave, eventos: r.eventos.filter((e) => !e.cancelado), conta: r.conta });
      })
      .catch((err) => {
        if (!vivo) return;
        toast.error(mensagemDoErro(err, "Não foi possível ler os eventos."));
        setCarga((c) => ({ ...c, chave }));
      });
    return () => {
      vivo = false;
    };
    // `chave` resume janela, agendas visíveis e recargas.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pronto, chave]);

  const eventos = useMemo(() => (pronto ? carga.eventos : []), [pronto, carga.eventos]);
  const conta = carga.conta;
  const carregandoEventos = pronto && carga.chave !== chave;
  const carregarEventos = () => setRecarga((n) => n + 1);

  const atualizarTudo = () => {
    void carregarBase().then(carregarEventos);
  };

  const filtrados = useMemo(() => {
    const t = busca.trim().toLowerCase();
    if (!t) return eventos;
    return eventos.filter((e) =>
      [e.titulo, e.local, e.descricao, e.organizador].some((c) => c?.toLowerCase().includes(t)),
    );
  }, [eventos, busca]);

  const capacidades: CapacidadesAgenda =
    base.tipo === "ok" ? base.capacidades : { conectado: false, ler: false, eventos: false, criarAgendas: false, lista: false };
  const podeCriarEvento =
    capacidades.eventos && calendarios.some((c) => c.acesso === "owner" || c.acesso === "writer");

  const mudarOcultas = (nova: Set<string>) => {
    setOcultas(nova);
    gravar(CHAVE_OCULTAS, [...nova]);
  };

  const criarEvento = (inicio?: Date, fim?: Date, diaInteiro?: boolean) => {
    setAberto(null);
    const ini = inicio ?? (() => {
      const d = new Date(data);
      const agora = new Date();
      d.setHours(agora.getHours() + 1, 0, 0, 0);
      return d;
    })();
    setFormEvento({ evento: null, inicial: { inicio: ini, fim: fim ?? new Date(ini.getTime() + 3600_000), diaInteiro } });
  };

  // Atalhos do Google Agenda: T (hoje), D/W/M/A (visões), C (criar), ←/→.
  useEffect(() => {
    const tecla = (ev: KeyboardEvent) => {
      const alvo = ev.target as HTMLElement | null;
      if (ev.ctrlKey || ev.metaKey || ev.altKey) return;
      if (alvo && (alvo.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(alvo.tagName))) return;
      if (aberto || formEvento || formAgenda) return;
      const k = ev.key.toLowerCase();
      const v = VISOES.find((x) => x.atalho.toLowerCase() === k);
      if (v) setVisao(v.id);
      else if (k === "t") setData(new Date());
      else if (k === "c" && podeCriarEvento) criarEvento();
      else if (k === "arrowleft" || k === "k" || k === "p") setData((d) => navegar(visao, d, -1));
      else if (k === "arrowright" || k === "j" || k === "n") setData((d) => navegar(visao, d, 1));
      else return;
      ev.preventDefault();
    };
    window.addEventListener("keydown", tecla);
    return () => window.removeEventListener("keydown", tecla);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [aberto, formEvento, formAgenda, visao, podeCriarEvento]);

  const irParaDia = (d: Date) => {
    setData(d);
    setVisao("dia");
  };
  const abrirEvento = (evento: AgendaEvento, alvo: HTMLElement) => setAberto({ evento, alvo });

  return (
    <Page title={`Agenda · ${product.name}`}>
      <div className="flex h-[calc(100dvh-var(--header-h))] w-full flex-col [--agenda-fundo:white] dark:[--agenda-fundo:var(--color-dark-700)]">
        {base.tipo === "carregando" && (
          <div className="flex flex-1 items-center justify-center">
            <Spinner color="primary" className="size-6" />
          </div>
        )}

        {(base.tipo === "desconectado" || base.tipo === "erro") && (
          <div className="flex flex-1 items-center justify-center px-4">
            <div className="dark:border-dark-600 dark:bg-dark-700 flex max-w-lg flex-col items-center gap-3 rounded-2xl border border-dashed border-gray-300 bg-white px-6 py-14 text-center">
              <CalendarDaysIcon className="dark:text-dark-300 size-10 text-gray-400" />
              <p className="dark:text-dark-100 font-medium text-gray-800">
                {base.tipo === "desconectado" ? "Conecte o Google Calendar" : "Não foi possível ler a agenda"}
              </p>
              <p className="dark:text-dark-300 max-w-md text-sm text-gray-500">
                {base.tipo === "desconectado"
                  ? "Autorize o Oracle a acessar sua agenda em Conectores. Seus eventos e agendas aparecem aqui."
                  : base.msg}
              </p>
              <div className="flex gap-2">
                <Button component={Link} to={conectoresPath} color="primary" className="rounded-lg">
                  Abrir Conectores
                </Button>
                {base.tipo === "erro" && (
                  <Button
                    variant="outlined"
                    className="rounded-lg"
                    onClick={() => {
                      setBase({ tipo: "carregando" });
                      void carregarBase();
                    }}
                  >
                    Tentar de novo
                  </Button>
                )}
              </div>
            </div>
          </div>
        )}

        {base.tipo === "ok" && (
          <>
            <AgendaBarra
              titulo={tituloDaVisao(visao, data)}
              visao={visao}
              conta={conta}
              busca={busca}
              carregando={carregandoEventos}
              onMenu={() => setLateral((v) => !v)}
              onHoje={() => setData(new Date())}
              onAnterior={() => setData((d) => navegar(visao, d, -1))}
              onProximo={() => setData((d) => navegar(visao, d, 1))}
              onVisao={setVisao}
              onBusca={setBusca}
              onAtualizar={atualizarTudo}
            />
            <div className="relative flex min-h-0 flex-1">
              {lateral && (
                <>
                  {/* Em tela estreita a lateral vira gaveta sobre a grade. */}
                  <div className="fixed inset-0 z-40 bg-gray-900/30 lg:hidden" onClick={() => setLateral(false)} />
                  <aside className="dark:bg-dark-800 fixed inset-y-0 left-0 z-50 w-72 bg-gray-50 pt-3 shadow-xl lg:static lg:z-auto lg:w-64 lg:shrink-0 lg:bg-transparent lg:pt-0 lg:shadow-none dark:lg:bg-transparent">
                    <AgendaLateral
                      data={data}
                      calendarios={calendarios}
                      ocultas={ocultasEfetivas}
                      capacidades={capacidades}
                      conectoresPath={conectoresPath}
                      onEscolherDia={(d) => {
                        setData(d);
                        if (window.innerWidth < 1024) setLateral(false);
                      }}
                      onCriarEvento={() => criarEvento()}
                      onCriarAgenda={() => setFormAgenda({ agenda: null })}
                      onAlternar={(id) => {
                        const nova = new Set(ocultasEfetivas);
                        if (nova.has(id)) nova.delete(id);
                        else nova.add(id);
                        mudarOcultas(nova);
                      }}
                      onSoEsta={(id) => mudarOcultas(new Set(calendarios.filter((c) => c.id !== id).map((c) => c.id)))}
                      onConfigurar={(a) => setFormAgenda({ agenda: a })}
                      onOcultar={async (a) => {
                        try {
                          await ajustarAgendaNaListaApi(a.id, { oculta: true });
                          toast.success(`"${a.nome}" saiu da sua lista.`);
                          void carregarBase();
                        } catch (err) {
                          toast.error(mensagemDoErro(err, "Não foi possível ocultar a agenda."));
                        }
                      }}
                    />
                  </aside>
                </>
              )}
              <main
                className={clsx(
                  "dark:border-dark-600 dark:bg-dark-700 mx-2 mb-2 min-w-0 flex-1 overflow-hidden rounded-2xl border border-gray-200 bg-white sm:mx-3 sm:mb-3",
                  lateral && "lg:ml-0",
                )}
              >
                {(visao === "dia" || visao === "semana") && (
                  <GradeHorarios
                    dias={janela.dias}
                    eventos={filtrados}
                    podeCriar={podeCriarEvento}
                    onAbrirEvento={abrirEvento}
                    onCriar={criarEvento}
                    onIrParaDia={irParaDia}
                  />
                )}
                {visao === "mes" && (
                  <GradeMes
                    dias={janela.dias}
                    mes={data.getMonth()}
                    eventos={filtrados}
                    podeCriar={podeCriarEvento}
                    onAbrirEvento={abrirEvento}
                    onCriar={criarEvento}
                    onIrParaDia={irParaDia}
                  />
                )}
                {visao === "lista" && <ListaAgenda eventos={filtrados} onAbrirEvento={abrirEvento} />}
              </main>
            </div>
          </>
        )}
      </div>

      {aberto && (
        <EventoDetalhe
          evento={aberto.evento}
          alvo={aberto.alvo}
          agenda={calendarios.find((c) => c.id === aberto.evento.calendarioId)}
          capacidades={capacidades}
          onFechar={() => setAberto(null)}
          onEditar={(e) => {
            setAberto(null);
            setFormEvento({ evento: e });
          }}
          onMudou={() => void carregarEventos()}
        />
      )}

      {formEvento && (
        <EventoFormModal
          key={formEvento.evento ? `${formEvento.evento.calendarioId}-${formEvento.evento.id}` : `novo-${formEvento.inicial?.inicio.getTime()}`}
          aberto
          evento={formEvento.evento}
          inicial={formEvento.inicial}
          calendarios={calendarios}
          onFechar={() => setFormEvento(null)}
          onSalvo={() => void carregarEventos()}
        />
      )}

      {formAgenda && (
        <AgendaFormModal
          key={formAgenda.agenda?.id ?? "nova"}
          aberto
          agenda={formAgenda.agenda}
          capacidades={capacidades}
          onFechar={() => setFormAgenda(null)}
          onSalvo={() => void carregarBase()}
        />
      )}
    </Page>
  );
}
