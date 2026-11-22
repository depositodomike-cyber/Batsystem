import { useMemo } from "react";

import { useConnectorsContext } from "@/app/contexts/connectors/context";
import { fetchCaixaDeEntradaApi } from "@/services/api/email";
import {
  janelaDeHoje,
  obterBriefingApi,
  periodoPelaHora,
} from "@/services/api/briefing";
import { Aviso, Carregando, Linha, Resumo } from "./comum";
import { tempoRelativo, useCarga, type CorpoWidgetProps } from "./util";

const PROVEDORES = ["gmail", "outlook", "imap"] as const;
/** Categorias do Gmail que não são "caixa principal". */
const CATEGORIAS_SECUNDARIAS = new Set(["Promoções", "Social", "Atualizações", "Fóruns"]);

interface EmailWidget {
  chave: string;
  remetente: string;
  assunto: string;
  data: string;
  motivo?: string;
  prioridade: boolean;
  naoLido: boolean;
}

/**
 * E-mails importantes, somente leitura. Duas fontes que já existem: as
 * comunicações que o Resumo Matinal de hoje classificou como "atenção" ou
 * "importante", e os não lidos da caixa principal de cada conta conectada.
 */
export function EmailsWidget({ config, resumido, recarga }: CorpoWidgetProps) {
  const { isConnected, getContas } = useConnectorsContext();
  const soNaoLidos = config.soNaoLidos !== false;

  const caixas = useMemo(() => {
    const lista: { provedor: string; conta: string | null }[] = [];
    for (const p of PROVEDORES) {
      if (!isConnected(p)) continue;
      const contas = getContas(p);
      if (contas.length === 0) lista.push({ provedor: p, conta: null });
      for (const c of contas) lista.push({ provedor: p, conta: c.contaRef || null });
    }
    return lista;
  }, [isConnected, getContas]);
  const assinatura = caixas.map((c) => `${c.provedor}|${c.conta ?? ""}`).join(",");

  const carga = useCarga<EmailWidget[]>(
    async () => {
      const janela = janelaDeHoje(periodoPelaHora());
      const [briefing, ...caixasLidas] = await Promise.all([
        obterBriefingApi(janela.data, janela.periodo).catch(() => null),
        ...caixas.map((c) =>
          fetchCaixaDeEntradaApi(c.provedor, { conta: c.conta, limite: 20 })
            .then((r) => ({ caixa: c, emails: r.emails }))
            .catch(() => null),
        ),
      ]);

      const prioridades: EmailWidget[] = (briefing?.comunicacoes ?? [])
        .filter((c) => c.nivel === "atencao" || c.nivel === "importante")
        .map((c) => ({
          chave: `b:${c.email.id}`,
          remetente: c.email.remetenteNome || c.email.remetenteEmail,
          assunto: c.email.assunto,
          data: c.email.data,
          motivo: c.resumo || c.motivo,
          prioridade: true,
          naoLido: false,
        }));
      const vistos = new Set(prioridades.map((p) => p.chave.slice(2)));

      const caixa: EmailWidget[] = [];
      for (const lida of caixasLidas) {
        if (!lida) continue;
        for (const e of lida.emails) {
          if (vistos.has(e.id)) continue;
          if (soNaoLidos && !e.naoLido) continue;
          if (e.marcadores?.some((m) => CATEGORIAS_SECUNDARIAS.has(m))) continue;
          caixa.push({
            chave: `${lida.caixa.provedor}|${lida.caixa.conta ?? ""}|${e.id}`,
            remetente: e.remetenteNome || e.remetenteEmail,
            assunto: e.assunto,
            data: e.data,
            prioridade: false,
            naoLido: !!e.naoLido,
          });
        }
      }
      caixa.sort((a, b) => Date.parse(b.data) - Date.parse(a.data));
      if (!briefing && caixas.length > 0 && caixasLidas.every((c) => c === null)) {
        throw new Error("sem caixa");
      }
      return [...prioridades, ...caixa].slice(0, 30);
    },
    [assinatura, soNaoLidos, recarga],
    () => "Não foi possível ler a caixa de entrada.",
  );

  if (carga.estado === "carregando") return <Carregando />;
  const lista = carga.estado === "ok" ? carga.dado : (carga.dado ?? []);
  if (carga.estado === "erro" && lista.length === 0) {
    return <Aviso erro>{carga.mensagem}</Aviso>;
  }
  if (lista.length === 0) {
    return (
      <Aviso>
        {caixas.length === 0
          ? "Nenhuma conta de e-mail conectada."
          : "Nada importante pendente agora."}
      </Aviso>
    );
  }
  if (resumido) {
    return (
      <Resumo
        total={lista.length}
        rotulo={lista.length === 1 ? "e-mail importante" : "e-mails importantes"}
        primeiro={`${lista[0].remetente} · ${lista[0].assunto}`}
      />
    );
  }
  return (
    <ul>
      {lista.map((e) => (
        <Linha
          key={e.chave}
          titulo={e.assunto}
          apoio={e.motivo ? `${e.remetente} — ${e.motivo}` : e.remetente}
          lado={tempoRelativo(e.data)}
          ponto={e.prioridade ? "bg-amber-500" : e.naoLido ? "bg-primary-500" : undefined}
          destaque={e.prioridade || e.naoLido}
        />
      ))}
    </ul>
  );
}
