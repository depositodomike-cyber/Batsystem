// ----------------------------------------------------------------------
// "Suas tarefas" no Resumo Matinal: o que já venceu e o que vence hoje,
// lido do quadro de Tarefas neste navegador — sem esperar a IA. Atualiza a
// cada minuto e quando um prazo vence (evento dos avisos).
// ----------------------------------------------------------------------

import { useEffect, useState } from "react";
import { Link } from "react-router";
import clsx from "clsx";
import { CheckCircleIcon } from "@heroicons/react/24/outline";

import { PRIORITY_META } from "@/app/pages/apps/kanban/data";
import { RECORRENCIA_ROTULO, rotuloPrazo } from "@/app/pages/apps/kanban/prazos";
import {
  caminhoDaTarefa,
  EVENTO_AVISOS,
} from "@/app/pages/ceo/tarefas/avisosPrazo";
import { tarefasDoDia, type TarefaDoDia } from "./operacoes";
import { Item, Meta, Secao } from "./Secoes";

export function SuasTarefas({ en }: { en: boolean }) {
  const [dados, setDados] = useState(() => tarefasDoDia());

  useEffect(() => {
    const atualizar = () => setDados(tarefasDoDia());
    const t = window.setInterval(atualizar, 60_000);
    window.addEventListener(EVENTO_AVISOS, atualizar);
    window.addEventListener("focus", atualizar);
    return () => {
      window.clearInterval(t);
      window.removeEventListener(EVENTO_AVISOS, atualizar);
      window.removeEventListener("focus", atualizar);
    };
  }, []);

  const grupos: { rotulo: string; itens: TarefaDoDia[]; vencida: boolean }[] = [
    { rotulo: en ? "Overdue" : "Vencidas", itens: dados.vencidas, vencida: true },
    { rotulo: en ? "Due today" : "Para hoje", itens: dados.hoje, vencida: false },
  ].filter((g) => g.itens.length > 0);

  return (
    <Secao
      titulo={en ? "Your tasks" : "Suas tarefas"}
      icone={<CheckCircleIcon />}
      extra={
        <Link
          to="/oracle/todo"
          className="text-primary-600 dark:text-primary-400 text-xs font-medium hover:underline"
        >
          {en ? "Open Tasks" : "Abrir Tarefas"}
        </Link>
      }
    >
      {grupos.length === 0 ? (
        <Item refId="tarefas-vazio" ativo={false}>
          <p className="dark:text-dark-300 text-sm text-gray-500">
            {en ? "Nothing due today." : "Nada vencendo hoje."}
          </p>
        </Item>
      ) : (
        grupos.flatMap((g) =>
          g.itens.map((t, i) => (
            <Item key={`${g.rotulo}-${t.id}`} refId={`tarefa-${t.id}`} ativo={false}>
              {i === 0 && (
                <p
                  className={clsx(
                    "mb-2 text-tiny font-semibold tracking-wider uppercase",
                    g.vencida
                      ? "text-error dark:text-error-light"
                      : "dark:text-dark-300 text-gray-400",
                  )}
                >
                  {g.rotulo}
                </p>
              )}
              <div className="flex items-start gap-3">
                <div
                  className={clsx(
                    "w-24 shrink-0 pt-0.5 text-sm font-semibold tabular-nums",
                    g.vencida
                      ? "text-error dark:text-error-light"
                      : "text-primary-600 dark:text-primary-400",
                  )}
                >
                  {rotuloPrazo(t.prazo)}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <Link
                      to={caminhoDaTarefa({ boardId: t.boardId, taskId: t.id })}
                      className="dark:text-dark-50 font-medium text-gray-800 hover:underline"
                    >
                      {t.titulo}
                    </Link>
                    {t.prioridade && (
                      <span
                        className={clsx(
                          "text-tiny flex items-center gap-1 font-medium",
                          PRIORITY_META[t.prioridade].text,
                        )}
                      >
                        <span
                          className={clsx(
                            "size-1.5 rounded-full",
                            PRIORITY_META[t.prioridade].dot,
                          )}
                        />
                        {PRIORITY_META[t.prioridade].label}
                      </span>
                    )}
                  </div>
                  <Meta>
                    {t.quadro} · {t.etapa}
                    {t.recorrencia ? ` · ${RECORRENCIA_ROTULO[t.recorrencia]}` : ""}
                    {t.agenda ? ` · ${t.agenda.titulo}` : ""}
                  </Meta>
                </div>
              </div>
            </Item>
          )),
        )
      )}
    </Secao>
  );
}
