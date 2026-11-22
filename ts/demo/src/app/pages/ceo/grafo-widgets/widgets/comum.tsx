import type { ReactNode } from "react";
import clsx from "clsx";

import { Spinner } from "@/components/ui";


export function Carregando() {
  return (
    <div className="dark:text-dark-300 flex h-full min-h-16 items-center justify-center gap-2 text-xs text-gray-500">
      <Spinner className="size-4" />
      Carregando…
    </div>
  );
}

export function Aviso({ children, erro }: { children: ReactNode; erro?: boolean }) {
  return (
    <div
      className={clsx(
        "flex h-full min-h-16 items-center justify-center px-4 py-3 text-center text-xs",
        erro ? "text-red-600 dark:text-red-400" : "dark:text-dark-300 text-gray-500",
      )}
    >
      {children}
    </div>
  );
}

/** Linha de lista compacta: título, apoio e um marcador à direita. */
export function Linha({
  titulo,
  apoio,
  lado,
  ponto,
  destaque,
}: {
  titulo: ReactNode;
  apoio?: ReactNode;
  lado?: ReactNode;
  /** Cor do pontinho à esquerda (classe bg-*). */
  ponto?: string;
  destaque?: boolean;
}) {
  return (
    <li className="dark:border-dark-500/40 flex items-start gap-2 border-b border-gray-200/50 px-3 py-2 last:border-b-0">
      {ponto && <span className={clsx("mt-1.5 size-1.5 shrink-0 rounded-full", ponto)} />}
      <div className="min-w-0 flex-1">
        <p
          className={clsx(
            "truncate text-xs",
            destaque
              ? "dark:text-dark-50 font-semibold text-gray-900"
              : "dark:text-dark-100 text-gray-700",
          )}
        >
          {titulo}
        </p>
        {apoio && (
          <p className="dark:text-dark-300 text-tiny line-clamp-2 text-gray-500">{apoio}</p>
        )}
      </div>
      {lado && (
        <span className="dark:text-dark-300 text-tiny shrink-0 tabular-nums text-gray-400">
          {lado}
        </span>
      )}
    </li>
  );
}

/** Visão resumida: um número grande e a primeira linha. */
export function Resumo({
  total,
  rotulo,
  primeiro,
}: {
  total: number;
  rotulo: string;
  primeiro?: string;
}) {
  return (
    <div className="flex h-full flex-col justify-center gap-0.5 px-3 py-2">
      <p className="dark:text-dark-50 text-lg leading-none font-semibold text-gray-900 tabular-nums">
        {total}
        <span className="dark:text-dark-300 ms-1.5 text-xs font-normal text-gray-500">
          {rotulo}
        </span>
      </p>
      {primeiro && (
        <p className="dark:text-dark-200 truncate text-xs text-gray-600">{primeiro}</p>
      )}
    </div>
  );
}

