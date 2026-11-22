import {
  ehNaoConectado,
  listarEventosAgendaApi,
  mensagemDoErro,
  type AgendaEvento,
} from "@/services/api/googleConectores";
import { Aviso, Carregando, Linha, Resumo } from "./comum";
import { hora, useCarga, type CorpoWidgetProps } from "./util";

function inicioDoDia(agora: number, offset: number) {
  const d = new Date(agora);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + offset).getTime();
}

/** Próximos compromissos de hoje (e amanhã), do conector Google Calendar. */
export function AgendaWidget({ config, resumido, recarga }: CorpoWidgetProps) {
  const incluirAmanha = config.incluirAmanha !== false;
  const carga = useCarga<{ desconectado: boolean; eventos: AgendaEvento[]; agora: number }>(
    () =>
      listarEventosAgendaApi(100)
        .then((r) => ({ desconectado: false, eventos: r.eventos ?? [], agora: Date.now() }))
        .catch((e: unknown) => {
          if (ehNaoConectado(e)) return { desconectado: true, eventos: [], agora: Date.now() };
          throw e;
        }),
    [recarga],
    (e) => mensagemDoErro(e, "Não foi possível ler a agenda."),
  );

  if (carga.estado === "carregando") return <Carregando />;
  if (carga.estado === "erro" && !carga.dado) return <Aviso erro>{carga.mensagem}</Aviso>;
  const dado = carga.estado === "ok" ? carga.dado : carga.dado!;
  if (dado.desconectado) return <Aviso>Google Calendar não conectado.</Aviso>;

  const { agora } = dado;
  const fim = inicioDoDia(agora, incluirAmanha ? 2 : 1);
  const amanha = inicioDoDia(agora, 1);
  const eventos = dado.eventos
    .filter((e) => !e.cancelado)
    .filter((e) => Date.parse(e.fim) >= agora && Date.parse(e.inicio) < fim)
    .sort((a, b) => Date.parse(a.inicio) - Date.parse(b.inicio));

  if (eventos.length === 0) {
    return <Aviso>Sem compromissos {incluirAmanha ? "hoje nem amanhã" : "hoje"}.</Aviso>;
  }
  if (resumido) {
    const p = eventos[0];
    return (
      <Resumo
        total={eventos.length}
        rotulo={eventos.length === 1 ? "compromisso" : "compromissos"}
        primeiro={`${p.diaInteiro ? "Dia todo" : hora(p.inicio)} · ${p.titulo}`}
      />
    );
  }
  return (
    <ul>
      {eventos.map((e) => {
        const ehAmanha = Date.parse(e.inicio) >= amanha;
        const emCurso = Date.parse(e.inicio) <= agora;
        return (
          <Linha
            key={e.id}
            titulo={e.titulo || "(sem título)"}
            apoio={[ehAmanha ? "Amanhã" : null, e.local].filter(Boolean).join(" · ") || undefined}
            lado={e.diaInteiro ? "dia todo" : `${hora(e.inicio)}–${hora(e.fim)}`}
            ponto={emCurso ? "bg-emerald-500" : ehAmanha ? "bg-gray-400" : "bg-primary-500"}
            destaque={emCurso}
          />
        );
      })}
    </ul>
  );
}
