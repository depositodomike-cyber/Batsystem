import clsx from "clsx";

import { Aviso, Carregando } from "./comum";
import { type CorpoWidgetProps } from "./util";
import { JANELAS, fmtTokens, useUsoTokens } from "./usoTokens";

/** Indicadores de uso do Oracle: total de tokens por janela. */
export function TokensWidget({ resumido, recarga }: CorpoWidgetProps) {
  const { dados, erro } = useUsoTokens(recarga);

  if (!dados) {
    return erro ? <Aviso erro>Não foi possível ler o uso.</Aviso> : <Carregando />;
  }
  if (resumido) {
    return (
      <div className="grid h-full grid-cols-4 items-center px-2">
        {JANELAS.map(({ chave, label }) => (
          <div key={chave} className="text-center">
            <p className="dark:text-dark-50 text-sm font-semibold text-gray-900 tabular-nums">
              {fmtTokens(dados[chave].total)}
            </p>
            <p className="dark:text-dark-300 text-tiny text-gray-500">{label}</p>
          </div>
        ))}
      </div>
    );
  }
  return (
    <div className="grid h-full grid-cols-2 gap-px p-2">
      {JANELAS.map(({ chave, label }) => (
        <div
          key={chave}
          className={clsx(
            "dark:bg-dark-700/40 flex flex-col justify-center rounded-sm bg-gray-900/[.03] px-3 py-2",
          )}
        >
          <p className="dark:text-dark-300 text-tiny text-gray-500">Últimas {label}</p>
          <p className="dark:text-dark-50 text-base font-semibold text-gray-900 tabular-nums">
            {fmtTokens(dados[chave].total)}
          </p>
          <p className="dark:text-dark-300 text-tiny text-gray-500 tabular-nums">
            ↑ {fmtTokens(dados[chave].entrada)} · ↓ {fmtTokens(dados[chave].saida)}
          </p>
        </div>
      ))}
    </div>
  );
}
