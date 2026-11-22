import type { BriefingDados, Nivel } from "@/services/api/briefing";
import {
  janelaDeHoje,
  obterBriefingApi,
  periodoPelaHora,
} from "@/services/api/briefing";
import { Aviso, Carregando, Linha, Resumo } from "./comum";
import { hora, useCarga, type CorpoWidgetProps } from "./util";

const PONTO: Record<Nivel, string> = {
  atencao: "bg-red-500",
  importante: "bg-amber-500",
  oportunidade: "bg-emerald-500",
  informativo: "bg-gray-400",
};

/**
 * Resumo Matinal de hoje, só leitura. Se ainda não foi gerado, avisa — gerar
 * custa uma chamada de IA e é feito no próprio módulo, não aqui.
 */
export function ResumoMatinalWidget({ resumido, recarga }: CorpoWidgetProps) {
  const periodo = periodoPelaHora();
  const carga = useCarga<BriefingDados | null>(
    () => {
      const janela = janelaDeHoje(periodo);
      return obterBriefingApi(janela.data, janela.periodo);
    },
    [periodo, recarga],
    () => "Não foi possível carregar o resumo.",
  );

  if (carga.estado === "carregando") return <Carregando />;
  if (carga.estado === "erro" && !carga.dado) return <Aviso erro>{carga.mensagem}</Aviso>;
  const b = carga.estado === "ok" ? carga.dado : carga.dado!;
  if (!b) {
    return (
      <Aviso>
        O resumo {periodo === "noite" ? "noturno" : "matinal"} de hoje ainda não
        foi gerado.
      </Aviso>
    );
  }

  const destaques = [
    ...b.agenda
      .filter((a) => !a.passado && (a.nivel === "atencao" || a.nivel === "importante"))
      .map((a) => ({
        chave: a.ref,
        titulo: a.evento.titulo,
        apoio: a.nota || a.preparacao,
        lado: a.evento.diaInteiro ? "dia todo" : hora(a.evento.inicio),
        nivel: a.nivel,
      })),
    ...b.projetos
      .filter((p) => p.nivel === "atencao" || p.nivel === "importante")
      .map((p) => ({
        chave: p.ref,
        titulo: p.titulo,
        apoio: p.proximoPasso || p.situacao,
        lado: p.prazo ?? "",
        nivel: p.nivel,
      })),
    ...b.insights.map((i, n) => ({
      chave: `i${n}`,
      titulo: i.titulo,
      apoio: i.texto,
      lado: "",
      nivel: (i.tipo === "recomendacao" ? "informativo" : i.tipo) as Nivel,
    })),
  ];

  if (resumido) {
    return (
      <Resumo
        total={destaques.length}
        rotulo="destaques"
        primeiro={b.sintese || destaques[0]?.titulo}
      />
    );
  }
  return (
    <div>
      {b.sintese && (
        <p className="dark:text-dark-100 dark:border-dark-500/40 border-b border-gray-200/50 px-3 py-2 text-xs leading-relaxed text-gray-700">
          {b.sintese}
        </p>
      )}
      {b.clima && (
        <p className="dark:text-dark-300 text-tiny px-3 pt-2 text-gray-500">
          {b.clima.cidade} · {b.clima.condicao} · {Math.round(b.clima.temperatura)}°
        </p>
      )}
      {destaques.length === 0 ? (
        <Aviso>Sem destaques de atenção hoje.</Aviso>
      ) : (
        <ul>
          {destaques.map((d) => (
            <Linha
              key={d.chave}
              titulo={d.titulo}
              apoio={d.apoio}
              lado={d.lado}
              ponto={PONTO[d.nivel] ?? "bg-gray-400"}
            />
          ))}
        </ul>
      )}
    </div>
  );
}

