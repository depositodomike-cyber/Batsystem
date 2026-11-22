import { useEffect, useMemo, useState } from "react";

import { coletarOperacoes } from "@/app/pages/ceo/resumo-matinal/operacoes";
import type { OperacoesCliente } from "@/services/api/briefing";
import { Aviso, Linha, Resumo } from "./comum";
import { type CorpoWidgetProps } from "./util";

type Tarefa = NonNullable<OperacoesCliente["tarefas"]>[number];

const PONTO: Record<string, string> = {
  alta: "bg-error",
  media: "bg-warning",
  baixa: "bg-info",
};

/**
 * Tarefas em aberto do To-Do (quadros deste navegador), com prazo e
 * prioridade alta primeiro — a mesma ordem que o Resumo Matinal usa.
 */
function abertas(): Tarefa[] {
  try {
    return coletarOperacoes([]).tarefas ?? [];
  } catch {
    return [];
  }
}

function prazoCurto(iso?: string): string {
  if (!iso) return "";
  const [a, m, d] = iso.split("-").map(Number);
  const data = new Date(a, m - 1, d);
  const hoje = new Date();
  hoje.setHours(0, 0, 0, 0);
  const dias = Math.round((data.getTime() - hoje.getTime()) / 86_400_000);
  if (dias < 0) return "atrasada";
  if (dias === 0) return "hoje";
  if (dias === 1) return "amanhã";
  return data.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" });
}

export function TarefasWidget({ config, resumido, recarga }: CorpoWidgetProps) {
  const [versao, setVersao] = useState(0);
  const tarefas = useMemo(
    () => (versao + recarga >= 0 ? abertas() : []),
    [versao, recarga],
  );
  const soAlta = config.soAlta === true;

  useEffect(() => {
    const atualizar = () => setVersao((v) => v + 1);
    window.addEventListener("storage", atualizar);
    window.addEventListener("focus", atualizar);
    return () => {
      window.removeEventListener("storage", atualizar);
      window.removeEventListener("focus", atualizar);
    };
  }, []);

  const lista = soAlta ? tarefas.filter((t) => t.prioridade === "alta") : tarefas;
  if (lista.length === 0) {
    return <Aviso>{soAlta ? "Nenhuma tarefa de prioridade alta." : "Nenhuma tarefa em aberto."}</Aviso>;
  }
  if (resumido) {
    return (
      <Resumo
        total={lista.length}
        rotulo="em aberto"
        primeiro={lista[0].titulo}
      />
    );
  }
  return (
    <ul>
      {lista.map((t) => {
        const prazo = prazoCurto(t.prazo);
        return (
          <Linha
            key={`${t.projeto}|${t.id}`}
            titulo={t.titulo}
            apoio={[t.projeto, t.status].filter(Boolean).join(" · ")}
            lado={prazo}
            ponto={t.prioridade ? PONTO[t.prioridade] : undefined}
            destaque={prazo === "atrasada" || prazo === "hoje"}
          />
        );
      })}
    </ul>
  );
}
