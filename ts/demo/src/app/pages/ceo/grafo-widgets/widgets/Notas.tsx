import { useEffect, useMemo, useState } from "react";

import {
  EVENTO_NOTAS_ATUALIZADAS,
  lerNotas,
  type Nota,
} from "@/app/pages/ceo/notas-armazenamento";
import { Aviso, Linha, Resumo } from "./comum";
import { tempoRelativo, type CorpoWidgetProps } from "./util";

const MAX = 20;

function ultimas(): Nota[] {
  try {
    return [...lerNotas()]
      .sort((a, b) => (b.atualizadaEm || b.criadaEm) - (a.atualizadaEm || a.criadaEm))
      .slice(0, MAX);
  } catch {
    return [];
  }
}

/** Últimas notas (vivem neste navegador); atualiza quando as Notas mudam. */
export function NotasWidget({ resumido, recarga }: CorpoWidgetProps) {
  // Bump a cada mudança externa; a lista é relida do armazenamento.
  const [versao, setVersao] = useState(0);
  const notas = useMemo(
    () => (versao + recarga >= 0 ? ultimas() : []),
    [versao, recarga],
  );

  useEffect(() => {
    const atualizar = () => setVersao((v) => v + 1);
    window.addEventListener(EVENTO_NOTAS_ATUALIZADAS, atualizar);
    window.addEventListener("storage", atualizar);
    return () => {
      window.removeEventListener(EVENTO_NOTAS_ATUALIZADAS, atualizar);
      window.removeEventListener("storage", atualizar);
    };
  }, []);

  if (notas.length === 0) return <Aviso>Nenhuma nota ainda.</Aviso>;
  if (resumido) {
    return (
      <Resumo
        total={notas.length}
        rotulo="recentes"
        primeiro={notas[0].titulo || notas[0].corpo.slice(0, 80)}
      />
    );
  }
  return (
    <ul>
      {notas.map((n) => (
        <Linha
          key={n.id}
          titulo={n.titulo || "(sem título)"}
          apoio={[n.assunto, n.corpo.replace(/\s+/g, " ").slice(0, 140)]
            .filter(Boolean)
            .join(" — ")}
          lado={tempoRelativo(n.atualizadaEm || n.criadaEm)}
        />
      ))}
    </ul>
  );
}
