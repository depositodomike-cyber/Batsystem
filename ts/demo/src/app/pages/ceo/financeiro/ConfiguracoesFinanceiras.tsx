import { useEffect, useState, type FormEvent } from "react";
import { toast } from "sonner";
import { ArrowPathIcon, ShieldCheckIcon, TrashIcon } from "@heroicons/react/24/outline";
import { Badge, Button, Card, Spinner } from "@/components/ui";
import { Input, Select, Switch } from "@/components/ui/Form";
import { ponteDesktop } from "@/utils/desktop";
import {
  adicionarConexaoApi,
  apagarDadosFinanceirosApi,
  atualizarPreferenciasApi,
  preferenciasFinanceirasApi,
  registrosFinanceirosApi,
  removerConexaoApi,
  sincronizarApi,
  type PreferenciasFinanceiras,
  type RegistroFinanceiro,
  type StatusFinanceiro,
} from "@/services/api/financeiro";
import { dataCurta, idade, resumoSincronizacao, ROTULO_STATUS } from "./modelo";
import { TituloSecao } from "./comum";

const ROTULO_EVENTO: Record<string, string> = {
  conexao_adicionada: "Conexão adicionada",
  conexao_removida: "Conexão removida",
  sincronizacao_iniciada: "Sincronização iniciada",
  sincronizacao_concluida: "Sincronização concluída",
  sincronizacao_falhou: "Sincronização falhou",
  conexao_sem_acesso: "Conexão sem acesso",
  categoria_alterada: "Categoria alterada",
  preferencias_alteradas: "Preferências alteradas",
  dados_apagados: "Dados apagados",
  respostas_descartadas: "Respostas do provedor descartadas",
};

/** Formulário de "colar o Item ID" (também usado no estado sem conexão). */
export function AdicionarConexao({ onAdicionada }: { onAdicionada: () => void }) {
  const [itemId, setItemId] = useState("");
  const [enviando, setEnviando] = useState(false);
  const enviar = async (e: FormEvent) => {
    e.preventDefault();
    if (!itemId.trim()) return;
    setEnviando(true);
    try {
      const { id } = await adicionarConexaoApi(itemId.trim());
      toast.success("Conexão adicionada", { description: "Buscando os dados no Meu Pluggy…" });
      setItemId("");
      const r = await sincronizarApi(id);
      const res = r.resultados[0];
      if (res?.ok) toast.success("Primeira sincronização concluída", { description: resumoSincronizacao(res) });
      else if (res) toast.error("Sincronização com problema", { description: res.mensagem ?? undefined });
      onAdicionada();
    } catch (err) {
      toast.error((err as { message?: string })?.message ?? "Não foi possível adicionar a conexão.");
    } finally {
      setEnviando(false);
    }
  };
  return (
    <form onSubmit={(e) => void enviar(e)} className="flex w-full max-w-lg flex-col gap-2 sm:flex-row sm:items-end">
      <Input
        label="Item ID do Meu Pluggy"
        value={itemId}
        onChange={(e) => setItemId(e.target.value)}
        placeholder="ex.: 3f1c2a9e-…"
        classNames={{ root: "flex-1" }}
        autoComplete="off"
      />
      <Button type="submit" color="primary" disabled={enviando || !itemId.trim()} className="gap-1.5">
        {enviando && <Spinner className="size-4" />}
        {enviando ? "Conectando…" : "Conectar"}
      </Button>
    </form>
  );
}

/** Oracle Desktop: Client ID/Secret da Pluggy gravados só neste computador (DPAPI). */
export function CredenciaisPluggyDesktop({ onSalvo }: { onSalvo?: () => void }) {
  const [disponivel, setDisponivel] = useState<boolean | null>(null);
  const [configurado, setConfigurado] = useState(false);
  const [clientId, setClientId] = useState("");
  const [clientSecret, setClientSecret] = useState("");
  const [salvando, setSalvando] = useState(false);

  useEffect(() => {
    const ponte = ponteDesktop();
    if (!ponte?.backend.credenciaisConfiguradas || !ponte.backend.salvarCredenciais) {
      setDisponivel(false);
      return;
    }
    void Promise.all([ponte.backend.estado(), ponte.backend.credenciaisConfiguradas()])
      .then(([estado, c]) => {
        setDisponivel(estado?.modo === "embutido");
        setConfigurado(Boolean(c?.pluggy));
      })
      .catch(() => setDisponivel(false));
  }, []);

  if (!disponivel) return null;

  const salvar = async (e: FormEvent) => {
    e.preventDefault();
    const ponte = ponteDesktop();
    if (!ponte?.backend.salvarCredenciais) return;
    setSalvando(true);
    try {
      const r = await ponte.backend.salvarCredenciais("pluggy", { clientId: clientId.trim(), clientSecret: clientSecret.trim() });
      if (r?.ok) {
        toast.success(r.mensagem);
        setConfigurado(true);
        setClientId("");
        setClientSecret("");
        onSalvo?.();
      } else if (r) toast.error(r.mensagem);
    } catch {
      toast.error("Não foi possível guardar as credenciais neste computador.");
    } finally {
      setSalvando(false);
    }
  };

  return (
    <form onSubmit={(e) => void salvar(e)} className="flex flex-col gap-3">
      <p className="dark:text-dark-300 text-xs text-gray-500">
        {configurado
          ? "Credenciais da Pluggy gravadas neste computador (cifradas pelo Windows). Cole novas para trocar."
          : "Cole o Client ID e o Client Secret da sua aplicação em dashboard.pluggy.ai. Ficam só neste computador, cifrados pelo Windows."}
      </p>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Input label="Client ID" value={clientId} onChange={(e) => setClientId(e.target.value)} autoComplete="off" />
        <Input label="Client Secret" type="password" value={clientSecret} onChange={(e) => setClientSecret(e.target.value)} autoComplete="off" />
      </div>
      <Button type="submit" color="primary" disabled={salvando || !clientId.trim() || !clientSecret.trim()} className="self-start">
        {salvando ? "Salvando…" : configurado ? "Trocar credenciais" : "Salvar credenciais"}
      </Button>
    </form>
  );
}

/**
 * Conexões com Sincronizar e Remover (com confirmação). Usada em Configurações
 * e no estado "conexão adicionada, ainda sem dados", onde as abas não aparecem.
 */
export function ListaConexoes({ status, onMudou }: { status: StatusFinanceiro; onMudou: () => void }) {
  const [sincronizando, setSincronizando] = useState<string | null>(null);
  const [removendo, setRemovendo] = useState<string | null>(null);

  const sincronizar = async (id: string) => {
    setSincronizando(id);
    try {
      const r = (await sincronizarApi(id)).resultados[0];
      if (r?.ok) toast.success("Sincronizado", { description: resumoSincronizacao(r) });
      else toast.error("Sincronização com problema", { description: r?.mensagem ?? undefined });
      onMudou();
    } catch (e) {
      toast.error((e as { message?: string })?.message ?? "Falha ao sincronizar.");
    } finally {
      setSincronizando(null);
    }
  };

  const remover = async (id: string) => {
    try {
      await removerConexaoApi(id);
      toast.success("Conexão removida", { description: "As contas e movimentações dela foram apagadas do Oracle." });
      setRemovendo(null);
      onMudou();
    } catch (e) {
      toast.error((e as { message?: string })?.message ?? "Não foi possível remover.");
    }
  };

  return (
        <ul className="dark:divide-dark-600 divide-y divide-gray-100">
          {status.conexoes.map((c) => {
            const r = ROTULO_STATUS[c.status];
            return (
              <li key={c.id} className="flex flex-col gap-2 py-3 lg:flex-row lg:items-center lg:justify-between">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="dark:text-dark-100 text-sm font-medium text-gray-800">{c.nomeInstituicao ?? "Banco"}</span>
                    <Badge color={r.cor} variant="soft" className="rounded-full">
                      {c.sincronizando ? "Sincronizando" : r.texto}
                    </Badge>
                  </div>
                  <p className="dark:text-dark-300 mt-0.5 text-xs text-gray-500">
                    Sincronizado {idade(c.ultimaSincronizacao)} · autorização{" "}
                    {c.consentimentoExpiraEm ? `válida até ${dataCurta(c.consentimentoExpiraEm)}` : "sem data de expiração informada"}
                  </p>
                  {c.mensagem && <p className="mt-0.5 text-xs text-rose-600 dark:text-rose-400">{c.mensagem}</p>}
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <Button variant="outlined" className="h-8 gap-1.5 px-3 text-xs" disabled={!!sincronizando} onClick={() => void sincronizar(c.id)}>
                    {sincronizando === c.id ? <Spinner className="size-4" /> : <ArrowPathIcon className="size-4" />} Sincronizar
                  </Button>
                  {removendo === c.id ? (
                    <>
                      <Button color="error" className="h-8 px-3 text-xs" onClick={() => void remover(c.id)}>
                        Confirmar remoção
                      </Button>
                      <Button variant="flat" className="h-8 px-3 text-xs" onClick={() => setRemovendo(null)}>
                        Cancelar
                      </Button>
                    </>
                  ) : (
                    <Button variant="flat" className="h-8 gap-1.5 px-3 text-xs" onClick={() => setRemovendo(c.id)}>
                      <TrashIcon className="size-4" /> Remover
                    </Button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
  );
}

export function ConfiguracoesFinanceiras({
  status,
  onMudou,
}: {
  status: StatusFinanceiro;
  onMudou: () => void;
}) {
  const [prefs, setPrefs] = useState<PreferenciasFinanceiras | null>(null);
  const [registros, setRegistros] = useState<RegistroFinanceiro[]>([]);
  const [confirmacao, setConfirmacao] = useState("");
  const [limite, setLimite] = useState("");

  useEffect(() => {
    void preferenciasFinanceirasApi().then((p) => {
      setPrefs(p);
      setLimite(String(p.limiteAlertaSaldo).replace(".", ","));
    });
    void registrosFinanceirosApi().then(setRegistros).catch(() => undefined);
  }, [status]);

  const salvarPrefs = async (d: Partial<Omit<PreferenciasFinanceiras, "niveisDisponiveis">>) => {
    try {
      setPrefs(await atualizarPreferenciasApi(d));
      toast.success("Preferência salva");
    } catch (e) {
      toast.error((e as { message?: string })?.message ?? "Não foi possível salvar.");
    }
  };

  const apagar = async () => {
    try {
      await apagarDadosFinanceirosApi();
      toast.success("Dados financeiros apagados do Oracle");
      setConfirmacao("");
      onMudou();
    } catch (e) {
      toast.error((e as { message?: string })?.message ?? "Não foi possível apagar.");
    }
  };

  return (
    <div className="flex flex-col gap-5">
      <Card className="p-4">
        <TituloSecao>Conexões e consentimentos</TituloSecao>
        <ListaConexoes status={status} onMudou={onMudou} />
        <div className="dark:border-dark-600 mt-3 border-t border-gray-100 pt-4">
          <p className="dark:text-dark-200 mb-2 text-xs font-medium text-gray-600">Adicionar outro banco (até 5 no Meu Pluggy)</p>
          <AdicionarConexao onAdicionada={onMudou} />
        </div>
      </Card>

      <CredenciaisDesktopCard onSalvo={onMudou} />

      {prefs && (
        <Card className="p-4">
          <TituloSecao>Monitoramento e permissões</TituloSecao>
          <div className="flex flex-col gap-4">
            <div>
              <Select
                label="Nível de autonomia financeira"
                value={prefs.nivelAutonomia}
                onChange={(e) => void salvarPrefs({ nivelAutonomia: e.target.value as "observacao" | "organizacao" })}
                data={[
                  { label: "1 · Observação — consultar e analisar", value: "observacao" },
                  { label: "2 · Organização — também criar metas, tarefas e lembretes", value: "organizacao" },
                  { label: "3 · Preparação — em breve", value: "preparacao", disabled: true },
                  { label: "4 · Execução — em breve", value: "execucao", disabled: true },
                ]}
              />
              <p className="dark:text-dark-400 text-tiny mt-1 text-gray-400">
                Só você muda este nível, aqui. O Oracle nunca altera as próprias permissões, não acessa senhas bancárias e não move dinheiro nesta versão.
              </p>
            </div>
            <Switch
              label="Incluir resumo financeiro no Resumo Matinal"
              checked={prefs.incluirNoResumoMatinal}
              onChange={(e) => void salvarPrefs({ incluirNoResumoMatinal: e.target.checked })}
            />
            <Switch
              label="Gerar insights financeiros após cada sincronização (envia só totais agregados à IA)"
              checked={prefs.insightsAutomaticos}
              onChange={(e) => void salvarPrefs({ insightsAutomaticos: e.target.checked })}
            />
            <form
              className="flex flex-col gap-2 sm:flex-row sm:items-end"
              onSubmit={(e) => {
                e.preventDefault();
                const v = Number(limite.replace(/\./g, "").replace(",", "."));
                if (Number.isFinite(v) && v >= 0) void salvarPrefs({ limiteAlertaSaldo: v });
              }}
            >
              <Input label="Avisar quando o saldo projetado ficar abaixo de (R$)" value={limite} onChange={(e) => setLimite(e.target.value)} inputMode="decimal" classNames={{ root: "sm:max-w-xs" }} />
              <Button type="submit" variant="outlined" className="h-9 px-3 text-xs">
                Salvar
              </Button>
            </form>
          </div>
        </Card>
      )}

      <Card className="p-4">
        <TituloSecao acao={<ShieldCheckIcon className="size-4 text-emerald-500" />}>Privacidade</TituloSecao>
        <ul className="dark:text-dark-300 list-disc pl-5 text-xs text-gray-500">
          <li>O Oracle só lê: não há Pix, transferência nem pagamento nesta versão.</li>
          <li>As credenciais da Pluggy ficam no backend; o Item ID fica cifrado no banco. Senhas bancárias nunca passam pelo Oracle.</li>
          <li>O Alfred consulta os dados já consolidados aqui (não o banco a cada pergunta) e recebe só o necessário para responder.</li>
          <li>Os registros de auditoria não guardam valores, descrições nem números de conta.</li>
        </ul>
        <div className="dark:border-dark-600 mt-4 border-t border-gray-100 pt-4">
          <p className="dark:text-dark-200 text-xs font-medium text-gray-600">Apagar todos os dados financeiros do Oracle</p>
          <p className="dark:text-dark-400 text-tiny text-gray-400">
            Remove conexões, contas, movimentações, metas e preferências. Não revoga a autorização no Meu Pluggy (faça isso em meu.pluggy.ai).
          </p>
          <div className="mt-2 flex flex-col gap-2 sm:flex-row sm:items-end">
            <Input value={confirmacao} onChange={(e) => setConfirmacao(e.target.value)} placeholder="Digite APAGAR" classNames={{ root: "sm:max-w-[12rem]" }} aria-label="Confirmação" />
            <Button color="error" disabled={confirmacao !== "APAGAR"} className="h-9 px-3 text-xs" onClick={() => void apagar()}>
              Apagar dados
            </Button>
          </div>
        </div>
      </Card>

      <Card className="p-4">
        <TituloSecao>Registro de eventos</TituloSecao>
        {registros.length ? (
          <ul className="dark:divide-dark-600 max-h-72 divide-y divide-gray-100 overflow-y-auto text-xs">
            {registros.map((r) => (
              <li key={r.id} className="flex justify-between gap-3 py-1.5">
                <span className="dark:text-dark-200 text-gray-600">{ROTULO_EVENTO[r.evento] ?? r.evento}</span>
                <span className="dark:text-dark-400 shrink-0 text-gray-400">{new Date(r.criadoEm).toLocaleString("pt-BR")}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="dark:text-dark-400 text-xs text-gray-400">Nenhum evento ainda.</p>
        )}
      </Card>
    </div>
  );
}

function CredenciaisDesktopCard({ onSalvo }: { onSalvo: () => void }) {
  const ponte = ponteDesktop();
  if (!ponte?.backend.salvarCredenciais) return null;
  return (
    <Card className="p-4">
      <TituloSecao>Credenciais da Pluggy (Oracle Desktop)</TituloSecao>
      <CredenciaisPluggyDesktop onSalvo={onSalvo} />
    </Card>
  );
}
