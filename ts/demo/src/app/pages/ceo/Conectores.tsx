// Import Dependencies
import { Fragment, useEffect, useMemo, useState } from "react";
import { useLocation } from "react-router";
import { toast } from "sonner";
import {
  Dialog,
  DialogPanel,
  DialogTitle,
  Transition,
  TransitionChild,
} from "@headlessui/react";
import {
  MagnifyingGlassIcon,
  XMarkIcon,
  CheckCircleIcon,
  CheckIcon,
  PlusIcon,
  Squares2X2Icon,
  ShieldCheckIcon,
  BoltIcon,
  ArrowPathIcon,
  ExclamationTriangleIcon,
  PencilSquareIcon,
  TrashIcon,
} from "@heroicons/react/24/outline";
import clsx from "clsx";

// Local Imports
import { Page } from "@/components/shared/Page";
import { PageTitle } from "@/components/shared/PageTitle";
import { Button, Badge, ScrollShadow } from "@/components/ui";
import { getCurrentProduct } from "@/app/navigation/ceoOs";
import {
  connectors as todosConectores,
  connectorCategories as todasCategorias,
  categoryById,
  type Connector,
} from "@/app/data/conectores";
import {
  isConnectorCategoryHiddenByOracle,
  isConnectorHiddenByOracle,
} from "@/configs/oracleModules";
import { useConnectorsContext } from "@/app/contexts/connectors/context";
import {
  checkContaConectorApi,
  ehMulticonta,
  getOauthAuthorizeUrlApi,
  ressincronizarConectorApi,
  salvarCredenciaisConectorApi,
  suportaRessincronizar,
  suportaTesteDeConexao,
  type ConectorStatus,
  type ContaConectada,
  type CredenciaisResumo,
} from "@/services/api/conectores";
import {
  credenciaisDoConector,
  exigeCredenciais,
  labelDoCampo,
} from "@/app/data/conector-credenciais";
import { isConnectorTemporarilyDisabled } from "@/app/data/temporarilyDisabledFeatures";
import { BotaoImportarDoDrive } from "./drive/ImportarDoDrive";
import { TelegramSection } from "./telegram/TelegramSection";
import { ponteDesktop } from "@/utils/desktop";

// ----------------------------------------------------------------------

type StatusFilter = "all" | "connected" | "available";

const ALL = "all";

// Catálogo exibido no Oracle: sem as categorias corporativas ocultas pelo
// módulo `corporateConnectors` (configs/oracleModules.ts). O catálogo completo
// segue intacto em app/data/conectores.ts.
const connectors = todosConectores.filter(
  (c) =>
    !isConnectorCategoryHiddenByOracle(c.category) &&
    !isConnectorHiddenByOracle(c.id),
);
const connectorCategories = todasCategorias.filter(
  (cat) => !isConnectorCategoryHiddenByOracle(cat.id),
);

/** Mensagem de erro da API, com um fallback por chamador. */
function mensagemErro(err: unknown, fallback: string): string {
  if (typeof err === "string") return err;
  if (err && typeof err === "object" && "message" in err) {
    const m = (err as { message: unknown }).message;
    if (Array.isArray(m) && typeof m[0] === "string") return m[0];
    if (typeof m === "string") return m;
  }
  return fallback;
}

function oauthErrMessage(err: unknown): string {
  return mensagemErro(
    err,
    "Não foi possível iniciar a autorização. Tente novamente.",
  );
}

/** Logo do conector como monograma colorido a partir da cor da marca. */
function ConnectorLogo({
  connector,
  size = "md",
}: {
  connector: Connector;
  size?: "sm" | "md" | "lg";
}) {
  const dims =
    size === "lg"
      ? "size-14 text-lg rounded-2xl"
      : size === "sm"
        ? "size-9 text-xs rounded-lg"
        : "size-11 text-sm rounded-xl";
  return (
    <span
      className={clsx(
        "grid shrink-0 place-items-center font-bold text-white shadow-sm",
        dims,
      )}
      style={{
        backgroundImage: `linear-gradient(140deg, ${connector.brand}, ${connector.brand}cc)`,
      }}
      aria-hidden="true"
    >
      {connector.initials}
    </span>
  );
}

// ----------------------------------------------------------------------

/**
 * `embutido`: renderizada como seção de Configurações de usuário — sem `<Page>`
 * nem padding externo (a página de configurações já dá), barra de filtros
 * alinhada ao conteúdo e grid ajustado à largura menor (a nav lateral ocupa
 * 224px). Cards, estados, drawer, credenciais e OAuth são os mesmos.
 */
export default function Conectores({ embutido = false }: { embutido?: boolean }) {
  const { pathname } = useLocation();
  const product = getCurrentProduct(pathname);

  const [query, setQuery] = useState("");
  const [activeCategory, setActiveCategory] = useState<string>(ALL);
  const [status, setStatus] = useState<StatusFilter>("all");
  const [selected, setSelected] = useState<Connector | null>(null);
  // Conector cujo formulário de credenciais está aberto (null = fechado).
  const [credenciaisPara, setCredenciaisPara] = useState<Connector | null>(
    null,
  );
  // Conta sendo editada no formulário (IMAP com várias contas); null = nova.
  const [credenciaisConta, setCredenciaisConta] = useState<string | null>(null);
  const abrirCredenciais = (c: Connector, conta: string | null = null) => {
    setCredenciaisConta(conta);
    setCredenciaisPara(c);
  };

  // Estado de conexão compartilhado (persistido) — também lido pelo modal de
  // compartilhamento do Feed.
  const {
    connectedIds: connected,
    isConnected,
    toggleConnection,
    getWorkspace,
    getCredenciais,
    getContas,
    aplicarStatus,
    sincronizar,
  } = useConnectorsContext();

  // "Sincronizar": busca de novo no servidor o estado de todas as conexões —
  // ex.: depois de autorizar o Google no navegador e voltar ao Oracle.
  const [sincronizando, setSincronizando] = useState(false);
  const sincronizarAgora = async () => {
    setSincronizando(true);
    try {
      await sincronizar();
      toast.success("Conexões atualizadas.");
    } catch {
      toast.error("Não foi possível falar com o servidor do Oracle.");
    } finally {
      setSincronizando(false);
    }
  };

  // Retorno do fluxo OAuth — o callback do backend devolve
  // ?conector=<id>&status=ok|erro (+ conta / motivo).
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const conectorId = params.get("conector");
    const status = params.get("status");
    if (!conectorId || !status) return;
    // Tira só os parâmetros do retorno OAuth: dentro de Configurações de
    // usuário a URL também carrega `?secao=conectores`, que precisa ficar.
    const restantes = new URLSearchParams(window.location.search);
    for (const k of ["conector", "status", "conta", "motivo"]) restantes.delete(k);
    const qs = restantes.toString();
    window.history.replaceState(
      window.history.state,
      "",
      window.location.pathname + (qs ? `?${qs}` : ""),
    );
    const nome =
      connectors.find((c) => c.id === conectorId)?.name ?? conectorId;
    // Pequeno atraso: o <Toaster/> é lazy (Root) e ainda não montou no
    // primeiro render pós-redirect — toasts disparados antes se perdem.
    // Sem cleanup de propósito: o toast é global e o StrictMode desmonta
    // o efeito uma vez em dev (um clearTimeout aqui o cancelaria).
    setTimeout(() => {
      if (status === "ok") {
        const conta = params.get("conta");
        toast.success(
          conta ? `${nome} conectado — ${conta}.` : `${nome} conectado.`,
        );
      } else {
        toast.error(params.get("motivo") ?? `Falha ao conectar o ${nome}.`);
      }
    }, 600);
  }, []);

  // Conectar com OAuth (Slack, Gmail, Outlook, Google Calendar) redireciona
  // para o consentimento do provedor; os demais conectores (e qualquer
  // desconexão) só alternam o estado.
  const handleToggle = (c: Connector) => {
    // Cinto de segurança: o card já não deixa clicar, mas o drawer pode estar
    // aberto de antes e o estado do conector pode mudar por outro caminho.
    if (isConnectorTemporarilyDisabled(c.id)) return;
    // Telegram conecta pelo código enviado ao bot (TelegramSection, no drawer).
    if (c.id === "telegram" && !isConnected(c.id)) {
      setSelected(c);
      return;
    }
    if (c.oauth && !isConnected(c.id)) {
      iniciarOauth(c);
      return;
    }
    // Conectores de credencial não têm consentimento no provedor: quem autoriza
    // é o app que a empresa criou lá, então conectar é informar os dados dele.
    if (exigeCredenciais(c.id) && !isConnected(c.id)) {
      abrirCredenciais(c);
      return;
    }
    toggleConnection(c.id);
  };

  // Consentimento OAuth no provedor. `adicionarConta` pede o seletor de
  // contas (Gmail/Outlook), para conectar uma conta além das que já estão.
  const iniciarOauth = (c: Connector, adicionarConta = false) => {
    getOauthAuthorizeUrlApi(c.id, { adicionarConta })
      .then(async (url) => {
        // Oracle Desktop: o Google recusa login em janela embutida, então o
        // consentimento abre no navegador do sistema e volta ao app pelo
        // protocolo oracle-desktop:// (a página recarrega com o resultado).
        const desktop = ponteDesktop();
        if (desktop) {
          if (!(await desktop.abrirExterno(url))) {
            throw new Error("Não foi possível abrir o navegador.");
          }
          toast(`Conclua a autorização do ${c.name} no navegador.`);
          return;
        }
        window.location.href = url;
      })
      .catch((err) => toast.error(oauthErrMessage(err)));
  };

  // "Adicionar outra conta": OAuth com seletor de contas ou formulário novo.
  const adicionarConta = (c: Connector) => {
    if (isConnectorTemporarilyDisabled(c.id)) return;
    if (c.oauth) iniciarOauth(c, true);
    else if (exigeCredenciais(c.id)) abrirCredenciais(c);
  };

  // Filtro combinado: busca + status. A categoria é aplicada por seção.
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return connectors.filter((c) => {
      if (status === "connected" && !connected.has(c.id)) return false;
      if (status === "available" && connected.has(c.id)) return false;
      if (activeCategory !== ALL && c.category !== activeCategory) return false;
      if (!q) return true;
      return (
        c.name.toLowerCase().includes(q) ||
        c.objective.toLowerCase().includes(q) ||
        categoryById[c.category]?.label.toLowerCase().includes(q) ||
        c.permissions.some((p) => p.toLowerCase().includes(q))
      );
    });
  }, [query, status, activeCategory, connected]);

  // Categorias que possuem resultados após os filtros (para as seções).
  const visibleCategories = useMemo(
    () =>
      connectorCategories.filter((cat) =>
        filtered.some((c) => c.category === cat.id),
      ),
    [filtered],
  );

  // Contagem por categoria (respeitando status + busca, ignorando a própria
  // seleção de categoria, para os números das pílulas não "sumirem").
  const pillCounts = useMemo(() => {
    const q = query.trim().toLowerCase();
    const base = connectors.filter((c) => {
      if (status === "connected" && !connected.has(c.id)) return false;
      if (status === "available" && connected.has(c.id)) return false;
      if (!q) return true;
      return (
        c.name.toLowerCase().includes(q) ||
        c.objective.toLowerCase().includes(q) ||
        categoryById[c.category]?.label.toLowerCase().includes(q) ||
        c.permissions.some((p) => p.toLowerCase().includes(q))
      );
    });
    const counts: Record<string, number> = { [ALL]: base.length };
    for (const cat of connectorCategories) {
      counts[cat.id] = base.filter((c) => c.category === cat.id).length;
    }
    return counts;
  }, [query, status, connected]);

  // Só conta os conectores visíveis: o estado salvo (cache local ou backend)
  // pode conter integrações que já não são exibidas.
  const connectedCount = connectors.filter((c) => connected.has(c.id)).length;
  const hasResults = filtered.length > 0;

  const conteudo = (
    <>
      <div
        className={
          embutido ? "min-w-0" : "transition-content w-full px-(--margin-x) py-6"
        }
      >
        {/* Cabeçalho */}
        {/* Título no fundo, no arranjo das seções da org (Regras,
            Colaboradores). Embutida, a coluna ao lado da nav não comporta os
            três StatCards à direita — eles quebravam em duas linhas e
            empurravam o título para baixo, desalinhando-o das outras seções —,
            então o resumo desce para baixo do subtítulo. */}
        <div
          className={clsx(
            "flex flex-col gap-4",
            !embutido && "sm:flex-row sm:items-end sm:justify-between",
          )}
        >
          <div className="flex flex-col gap-1">
            <PageTitle
              help={{
                description: (
                  <>
                    <p>
                      <strong>Conectores</strong> ligam o Oracle às ferramentas
                      que você já usa — e-mail, agenda, mensagens e
                      outros serviços — para sincronizar dados e automatizar
                      fluxos.
                    </p>
                    <p>
                      Use a busca, o filtro por status (todas, conectadas ou
                      disponíveis) e as categorias para encontrar uma
                      integração. Abra um card para ver as permissões e ative a
                      conexão; integrações via OAuth pedem sua autorização no
                      provedor. Depois de conectar, você pode testar a conexão
                      ou desconectar a qualquer momento.
                    </p>
                  </>
                ),
              }}
            >
              Conectores
            </PageTitle>
            <p className="dark:text-dark-300 max-w-xl text-sm text-gray-500">
              Conecte o Oracle às ferramentas que você já usa. Ative uma
              integração para sincronizar dados e automatizar fluxos.
            </p>
            <div className="mt-2">
              <Button
                variant="flat"
                className="h-8 gap-1.5 px-3 text-xs"
                disabled={sincronizando}
                onClick={() => void sincronizarAgora()}
                title="Busca de novo o estado das conexões (ex.: depois de autorizar no navegador)"
              >
                <ArrowPathIcon className={clsx("size-4", sincronizando && "animate-spin")} />
                {sincronizando ? "Sincronizando…" : "Sincronizar"}
              </Button>
            </div>
          </div>

          {/* Resumo */}
          <div className="flex flex-wrap gap-3">
            <StatCard
              icon={Squares2X2Icon}
              value={connectors.length}
              label="Integrações"
              tint="text-primary-500"
            />
            <StatCard
              icon={BoltIcon}
              value={connectedCount}
              label="Conectadas"
              tint="text-emerald-500"
            />
            <StatCard
              icon={ShieldCheckIcon}
              value={connectorCategories.length}
              label="Categorias"
              tint="text-indigo-500"
            />
          </div>
        </div>

        {/* Barra de ferramentas fixa: busca + status + categorias */}
        {/* `top-(--header-h)`: com `top-0` a barra grudava atrás do
            `.app-header` (sticky, 65px, z-20) e busca e filtros desapareciam ao
            rolar — justamente a única navegação da tela no celular. */}
        <div
          className={clsx(
            "dark:bg-dark-900 sticky top-(--header-h) z-10 mt-5 bg-gray-50 pt-2 pb-3",
            // Página própria: a faixa vai de borda a borda. Embutida, fica
            // alinhada à coluna de conteúdo (não invade a nav lateral).
            !embutido && "-mx-(--margin-x) px-(--margin-x)",
          )}
        >
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            {/* Busca */}
            <div className="relative w-full lg:max-w-xs">
              <span className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3">
                <MagnifyingGlassIcon className="size-4.5 text-gray-400" />
              </span>
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Buscar por nome, objetivo ou permissão…"
                className="form-input dark:bg-dark-700 dark:border-dark-450 dark:text-dark-100 dark:placeholder:text-dark-300 focus:border-primary-500 h-10 w-full rounded-lg border border-gray-300 bg-white pr-9 pl-10 text-sm text-gray-800 placeholder:text-gray-400 focus:ring-0"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => setQuery("")}
                  aria-label="Limpar busca"
                  className="absolute inset-y-0 right-0 flex items-center pr-3 text-gray-400 hover:text-gray-600"
                >
                  <XMarkIcon className="size-4.5" />
                </button>
              )}
            </div>

            {/* Filtro de status segmentado */}
            <div className="dark:bg-dark-700 inline-flex shrink-0 self-start rounded-lg bg-gray-200/70 p-1 lg:self-auto">
              {(
                [
                  { id: "all", label: "Todas" },
                  { id: "connected", label: "Conectadas" },
                  { id: "available", label: "Disponíveis" },
                ] as { id: StatusFilter; label: string }[]
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setStatus(opt.id)}
                  className={clsx(
                    "text-xs-plus rounded-lg px-3.5 py-1.5 font-medium transition-colors",
                    status === opt.id
                      ? "bg-primary-500/15 text-primary-600 dark:bg-primary-500/15 dark:text-primary-400"
                      : "dark:text-dark-300 dark:hover:text-dark-100 text-gray-500 hover:text-gray-700",
                  )}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {/* Pílulas de categoria — rolagem horizontal suave */}
          <ScrollShadow
            orientation="horizontal"
            size={24}
            className="hide-scrollbar mt-3 flex gap-2 overflow-x-auto pb-1"
          >
            <CategoryPill
              label="Todos"
              count={pillCounts[ALL] ?? 0}
              active={activeCategory === ALL}
              onClick={() => setActiveCategory(ALL)}
            />
            {connectorCategories.map((cat) => (
              <CategoryPill
                key={cat.id}
                label={cat.label}
                count={pillCounts[cat.id] ?? 0}
                active={activeCategory === cat.id}
                onClick={() => setActiveCategory(cat.id)}
              />
            ))}
          </ScrollShadow>
        </div>

        {/* Resultado */}
        {hasResults ? (
          <div className="mt-5 flex flex-col gap-10">
            {visibleCategories.map((cat) => {
              // Disponíveis primeiro, "Em breve" no fim: o sort é estável,
              // então a ordem do catálogo se mantém dentro de cada grupo.
              const items = filtered
                .filter((c) => c.category === cat.id)
                .sort(
                  (a, b) =>
                    Number(isConnectorTemporarilyDisabled(a.id)) -
                    Number(isConnectorTemporarilyDisabled(b.id)),
                );
              return (
                <section key={cat.id} className="scroll-mt-32">
                  <div className="flex items-baseline gap-2">
                    <h3 className="dark:text-dark-100 text-sm font-semibold text-gray-800">
                      {cat.label}
                    </h3>
                    <span className="dark:text-dark-300 text-tiny font-medium text-gray-400">
                      {items.length}
                    </span>
                  </div>
                  <p className="dark:text-dark-300 mt-0.5 text-xs text-gray-400">
                    {cat.description}
                  </p>

                  <div
                    className={clsx(
                      "mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2",
                      embutido ? "2xl:grid-cols-3" : "lg:grid-cols-3",
                    )}
                  >
                    {items.map((c) => (
                      <ConnectorCard
                        key={c.id}
                        connector={c}
                        connected={isConnected(c.id)}
                        disabled={isConnectorTemporarilyDisabled(c.id)}
                        onOpen={() => setSelected(c)}
                        onToggle={() => handleToggle(c)}
                      />
                    ))}
                  </div>
                </section>
              );
            })}
          </div>
        ) : (
          <div className="dark:border-dark-600 mt-8 grid place-items-center rounded-xl border border-dashed border-gray-300 px-6 py-16 text-center">
            <MagnifyingGlassIcon className="dark:text-dark-400 size-10 text-gray-300" />
            <p className="dark:text-dark-100 mt-3 text-sm font-medium text-gray-700">
              Nenhum conector encontrado
            </p>
            <p className="dark:text-dark-300 text-xs-plus mt-1 text-gray-400">
              Ajuste a busca ou os filtros para ver mais integrações.
            </p>
            <Button
              variant="outlined"
              className="mt-4 rounded-lg"
              onClick={() => {
                setQuery("");
                setStatus("all");
                setActiveCategory(ALL);
              }}
            >
              Limpar filtros
            </Button>
          </div>
        )}
      </div>

      {/* Drawer de detalhe */}
      <ConnectorDrawer
        connector={selected}
        connected={selected ? isConnected(selected.id) : false}
        workspace={selected ? getWorkspace(selected.id) : null}
        credenciais={selected ? getCredenciais(selected.id) : null}
        contas={selected ? getContas(selected.id) : []}
        close={() => setSelected(null)}
        onToggle={() => selected && handleToggle(selected)}
        onEditarCredenciais={(conta) =>
          selected && abrirCredenciais(selected, conta ?? null)
        }
        onAdicionarConta={() => selected && adicionarConta(selected)}
      />

      <CredenciaisModal
        key={`${credenciaisPara?.id ?? "nenhum"}|${credenciaisConta ?? ""}`}
        connector={credenciaisPara}
        conta={credenciaisConta}
        jaPreenchidos={
          credenciaisPara
            ? credenciaisConta
              ? (getContas(credenciaisPara.id).find(
                  (c) => c.contaRef === credenciaisConta,
                )?.credenciais?.campos ?? [])
              : ehMulticonta(credenciaisPara.id)
                ? []
                : (getCredenciais(credenciaisPara.id)?.campos ?? [])
            : []
        }
        close={() => setCredenciaisPara(null)}
        onSaved={aplicarStatus}
      />
    </>
  );

  if (embutido) return conteudo;
  return <Page title={`Conectores · ${product.name}`}>{conteudo}</Page>;
}

// ----------------------------------------------------------------------

function StatCard({
  icon: Icon,
  value,
  label,
  tint,
}: {
  icon: React.ElementType;
  value: number;
  label: string;
  tint: string;
}) {
  return (
    <div className="dark:border-dark-600 dark:bg-dark-700 flex items-center gap-3 rounded-xl border border-gray-200 bg-white px-4 py-2.5">
      <span
        className={clsx(
          "grid size-9 place-items-center rounded-lg bg-current/10",
          tint,
        )}
      >
        <Icon className={clsx("size-5 stroke-[1.5]", tint)} />
      </span>
      <div className="leading-tight">
        <p className="dark:text-dark-50 text-lg font-semibold text-gray-800">
          {value}
        </p>
        <p className="dark:text-dark-300 text-tiny-plus text-gray-400">
          {label}
        </p>
      </div>
    </div>
  );
}

// ----------------------------------------------------------------------

function CategoryPill({
  label,
  count,
  active,
  onClick,
}: {
  label: string;
  count: number;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={clsx(
        "text-xs-plus inline-flex shrink-0 items-center gap-1.5 rounded-lg border px-3.5 py-1.5 font-medium whitespace-nowrap transition-colors",
        active
          ? "border-primary-500/40 bg-primary-500/15 text-primary-600 dark:border-primary-500/40 dark:bg-primary-500/15 dark:text-primary-400"
          : "dark:border-dark-500 dark:bg-dark-700 dark:text-dark-200 dark:hover:border-dark-400 border-gray-300 bg-white text-gray-600 hover:border-gray-400 hover:text-gray-800",
      )}
    >
      {label}
      <span
        className={clsx(
          "rounded-lg px-1.5 text-[10px] font-semibold tabular-nums",
          active
            ? "bg-white/20 text-white"
            : "dark:bg-dark-500 dark:text-dark-200 bg-gray-100 text-gray-500",
        )}
      >
        {count}
      </span>
    </button>
  );
}

// ----------------------------------------------------------------------

function ConnectorCard({
  connector,
  connected,
  disabled,
  onOpen,
  onToggle,
}: {
  connector: Connector;
  connected: boolean;
  /** Integração ainda não liberada: visível, opaca e sem clique. */
  disabled: boolean;
  onOpen: () => void;
  onToggle: () => void;
}) {
  const totalPermissoes = connector.permissions.length;
  const rotuloPermissoes = `${totalPermissoes} ${
    totalPermissoes === 1 ? "permissão" : "permissões"
  }`;

  return (
    <div
      role={disabled ? undefined : "button"}
      tabIndex={disabled ? undefined : 0}
      aria-disabled={disabled || undefined}
      title={disabled ? "Integração ainda não disponível." : undefined}
      onClick={disabled ? undefined : onOpen}
      onKeyDown={
        disabled
          ? undefined
          : (e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                onOpen();
              }
            }
      }
      className={clsx(
        "dark:border-dark-600 dark:bg-dark-700 flex items-center gap-3 rounded-xl border border-gray-200 bg-white p-3",
        disabled
          ? // Não reusa DISABLED_MENU_CLASS: opacity-40 deixa o tile compacto
            // ilegível — aqui 60 é o mínimo que ainda lê.
            "cursor-not-allowed opacity-60"
          : "dark:hover:border-dark-400 focus-visible:ring-primary-500/50 cursor-pointer outline-hidden transition-colors hover:border-gray-300 focus-visible:ring-2",
      )}
    >
      <ConnectorLogo connector={connector} size="sm" />

      {/* Zona central: a única que encolhe (logo e rail são shrink-0). */}
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5">
          <h4
            className="dark:text-dark-100 text-xs-plus truncate font-semibold text-gray-800"
            title={connector.name}
          >
            {connector.name}
          </h4>
          {!disabled && !connected && connector.isNew && (
            <Badge
              color="info"
              variant="soft"
              className="text-tiny shrink-0 rounded-full"
            >
              Novo
            </Badge>
          )}
        </div>
        {/* Spans separados de propósito: o objetivo trunca, a contagem de
            permissões nunca desaparece. */}
        <p className="dark:text-dark-300 text-tiny mt-0.5 flex items-center gap-1 text-gray-400">
          <span className="truncate">{connector.objective}</span>
          <span className="dark:text-dark-400 shrink-0 text-gray-300">·</span>
          <span className="shrink-0">{rotuloPermissoes}</span>
        </p>
      </div>

      {/* Rail direito: sempre exatamente um elemento, para manter uma linha.
          Conectado não tem botão — gerenciar e desconectar ficam no drawer. */}
      {disabled ? (
        <Badge
          color="neutral"
          variant="soft"
          className="text-tiny shrink-0 rounded-full"
        >
          Em breve
        </Badge>
      ) : connected ? (
        <Badge
          color="success"
          variant="soft"
          className="text-tiny shrink-0 gap-1 rounded-full"
        >
          <CheckCircleIcon className="size-3.5" />
          Conectado
        </Badge>
      ) : (
        <Button
          color="primary"
          className="text-tiny h-7 shrink-0 gap-1 rounded-lg px-2.5"
          onClick={(e) => {
            e.stopPropagation();
            onToggle();
          }}
        >
          <PlusIcon className="size-3.5" />
          Conectar
        </Button>
      )}
    </div>
  );
}

// ----------------------------------------------------------------------

/**
 * Confirma a autorização contra a API do provedor (o backend renova o access
 * token pelo refresh token se estiver vencido).
 */
function TestarConexao({
  conectorId,
  conta,
  className,
}: {
  conectorId: string;
  /** Conta a testar, nos conectores com várias; ausente = a primeira. */
  conta?: string | null;
  className?: string;
}) {
  const [testando, setTestando] = useState(false);

  const testar = () => {
    setTestando(true);
    checkContaConectorApi(conectorId, conta)
      .then((c) => toast.success(`Conexão ativa — ${c}.`))
      .catch((err) => toast.error(oauthErrMessage(err)))
      .finally(() => setTestando(false));
  };

  return (
    <Button
      variant="outlined"
      className={clsx("text-xs-plus h-9 rounded-lg", className)}
      disabled={testando}
      onClick={testar}
    >
      {testando ? "Testando…" : "Testar conexão"}
    </Button>
  );
}

/**
 * "Ressincronizar": o servidor força a renovação do token (OAuth) ou um novo
 * login (IMAP), confirma a conta no provedor e atualiza o rótulo. Ao concluir,
 * o estado do conector na tela é substituído pelo que o servidor devolveu.
 */
function Ressincronizar({
  conectorId,
  conta,
  className,
  rotulo = "Ressincronizar",
}: {
  conectorId: string;
  /** Só esta conta; ausente = todas as contas do conector. */
  conta?: string | null;
  className?: string;
  rotulo?: string;
}) {
  const { aplicarStatus } = useConnectorsContext();
  const [rodando, setRodando] = useState(false);

  const rodar = async () => {
    setRodando(true);
    try {
      const r = await ressincronizarConectorApi(conectorId, conta);
      aplicarStatus(r);
      const falhas = r.sincronizacao.filter((s) => !s.ok);
      const ok = r.sincronizacao.filter((s) => s.ok);
      for (const f of falhas) {
        toast.error(`${f.conta ?? "Conta"}: ${f.erro ?? "falha ao ressincronizar."}`);
      }
      if (ok.length > 0) {
        toast.success(
          ok.length === 1
            ? `Ressincronizado — ${ok[0].conta ?? "conta ativa"}.`
            : `${ok.length} contas ressincronizadas.`,
        );
      } else if (falhas.length === 0) {
        toast.success("Conector atualizado.");
      }
    } catch (err) {
      toast.error(mensagemErro(err, "Não foi possível ressincronizar."));
    } finally {
      setRodando(false);
    }
  };

  return (
    <Button
      variant="outlined"
      className={clsx("text-xs-plus h-9 gap-1.5 rounded-lg", className)}
      disabled={rodando}
      onClick={rodar}
    >
      <ArrowPathIcon className={clsx("size-4", rodando && "animate-spin")} />
      {rodando ? "Ressincronizando…" : rotulo}
    </Button>
  );
}

/**
 * Contas de um conector multiconta (Gmail, Outlook, IMAP): cada uma com
 * testar/ressincronizar/editar/desconectar, e "Adicionar outra conta".
 */
function ContasDoConector({
  connector,
  contas,
  onEditar,
  onAdicionar,
}: {
  connector: Connector;
  contas: ContaConectada[];
  onEditar: (conta: string) => void;
  onAdicionar: () => void;
}) {
  const { desconectarConta } = useConnectorsContext();
  const [saindo, setSaindo] = useState<string | null>(null);
  const editavel = exigeCredenciais(connector.id);
  const testavel = suportaTesteDeConexao(connector.id);

  const desconectar = async (c: ContaConectada) => {
    setSaindo(c.contaRef);
    try {
      await desconectarConta(connector.id, c.contaRef);
      toast.success(`${c.conta ?? "Conta"} desconectada.`);
    } catch (err) {
      toast.error(mensagemErro(err, "Não foi possível desconectar a conta."));
    } finally {
      setSaindo(null);
    }
  };

  return (
    <div className="mt-4">
      <div className="flex items-center justify-between gap-2">
        <p className="dark:text-dark-200 text-xs font-semibold tracking-wider text-gray-500 uppercase">
          Contas conectadas
        </p>
        {contas.length > 1 && (
          <Ressincronizar
            conectorId={connector.id}
            rotulo="Ressincronizar todas"
            className="h-7 px-2 text-xs"
          />
        )}
      </div>
      <ul className="mt-2 space-y-2">
        {contas.map((c) => (
          <li
            key={c.contaRef || "padrao"}
            className="dark:border-dark-600 dark:bg-dark-800 rounded-lg border border-gray-200 bg-gray-50 px-3 py-2.5"
          >
            <div className="flex items-center gap-2">
              <BoltIcon className="size-4 shrink-0 text-emerald-500" />
              <p className="dark:text-dark-100 min-w-0 flex-1 truncate text-sm text-gray-700">
                {c.conta ?? (c.contaRef || "Conta autorizada")}
              </p>
            </div>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {testavel && (
                <TestarConexao
                  conectorId={connector.id}
                  conta={c.contaRef || null}
                  className="h-7 px-2 text-xs"
                />
              )}
              <Ressincronizar
                conectorId={connector.id}
                conta={c.contaRef || null}
                className="h-7 px-2 text-xs"
              />
              {editavel && c.contaRef && (
                <Button
                  variant="outlined"
                  className="h-7 gap-1 rounded-lg px-2 text-xs"
                  onClick={() => onEditar(c.contaRef)}
                >
                  <PencilSquareIcon className="size-3.5" />
                  Editar
                </Button>
              )}
              <Button
                variant="outlined"
                color="error"
                className="h-7 gap-1 rounded-lg px-2 text-xs"
                disabled={saindo === c.contaRef}
                onClick={() => desconectar(c)}
              >
                <TrashIcon className="size-3.5" />
                {saindo === c.contaRef ? "Desconectando…" : "Desconectar"}
              </Button>
            </div>
          </li>
        ))}
      </ul>
      <Button
        variant="outlined"
        className="text-xs-plus mt-3 h-9 w-full gap-1.5 rounded-lg"
        onClick={onAdicionar}
      >
        <PlusIcon className="size-4" />
        Adicionar outra conta
      </Button>
    </div>
  );
}

// ----------------------------------------------------------------------

function ConnectorDrawer({
  connector,
  connected,
  workspace,
  credenciais,
  contas,
  close,
  onToggle,
  onEditarCredenciais,
  onAdicionarConta,
}: {
  connector: Connector | null;
  connected: boolean;
  workspace: string | null;
  /** Campos de credencial preenchidos no servidor (nomes, nunca valores). */
  credenciais: CredenciaisResumo | null;
  /** Contas conectadas (várias em Gmail, Outlook e IMAP). */
  contas: ContaConectada[];
  close: () => void;
  onToggle: () => void;
  /** Abre o formulário de credenciais (`conta`: a conta a editar). */
  onEditarCredenciais: (conta?: string) => void;
  onAdicionarConta: () => void;
}) {
  const category = connector ? categoryById[connector.category] : undefined;
  const multiconta = connector ? ehMulticonta(connector.id) : false;
  const aviso = connector ? credenciaisDoConector(connector.id)?.aviso : undefined;

  return (
    <Transition show={!!connector}>
      <Dialog open={true} onClose={close} static autoFocus>
        <TransitionChild
          as="div"
          enter="ease-out duration-300"
          enterFrom="opacity-0"
          enterTo="opacity-100"
          leave="ease-in duration-200"
          leaveFrom="opacity-100"
          leaveTo="opacity-0"
          className="fixed inset-0 z-60 bg-gray-900/50 backdrop-blur-sm transition-opacity dark:bg-black/40"
        />

        <TransitionChild
          as={DialogPanel}
          enter="ease-out transform-gpu transition-transform duration-200"
          enterFrom="translate-x-full"
          enterTo="translate-x-0"
          leave="ease-in transform-gpu transition-transform duration-200"
          leaveFrom="translate-x-0"
          leaveTo="translate-x-full"
          className="dark:bg-dark-750 fixed inset-y-0 right-0 z-61 flex w-screen transform-gpu flex-col bg-white transition-transform duration-200 sm:inset-y-2 sm:mx-2 sm:w-[26rem] sm:rounded-xl"
        >
          {connector && (
            <>
              {/* Cabeçalho */}
              <div className="dark:border-dark-600 flex shrink-0 items-start justify-between gap-3 border-b border-gray-200 px-5 py-4">
                <div className="flex items-center gap-3">
                  <ConnectorLogo connector={connector} size="lg" />
                  <div>
                    <DialogTitle className="dark:text-dark-50 text-base font-semibold text-gray-800">
                      {connector.name}
                    </DialogTitle>
                    <p className="dark:text-dark-300 text-xs-plus text-gray-500">
                      {connector.objective}
                    </p>
                  </div>
                </div>
                <Button
                  onClick={close}
                  variant="flat"
                  isIcon
                  className="size-8 shrink-0 rounded-lg"
                  aria-label="Fechar"
                >
                  <XMarkIcon className="size-5" />
                </Button>
              </div>

              {/* Conteúdo */}
              <ScrollShadow
                size={4}
                className="hide-scrollbar flex-1 overflow-y-auto overscroll-contain px-5 py-4"
              >
                <div className="flex flex-wrap items-center gap-2">
                  {category && (
                    <Badge variant="soft" className="rounded-full">
                      {category.label}
                    </Badge>
                  )}
                  {connected ? (
                    <Badge
                      color="success"
                      variant="soft"
                      className="gap-1 rounded-full"
                    >
                      <CheckCircleIcon className="size-3.5" />
                      Conectado
                    </Badge>
                  ) : (
                    <Badge
                      color="neutral"
                      variant="soft"
                      className="rounded-full"
                    >
                      Não conectado
                    </Badge>
                  )}
                </div>

                {aviso && (
                  <div className="dark:border-warning/30 dark:bg-warning/10 mt-4 flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5">
                    <ExclamationTriangleIcon className="mt-0.5 size-4 shrink-0 text-amber-500" />
                    <p className="dark:text-dark-100 text-xs-plus text-gray-700">{aviso}</p>
                  </div>
                )}

                {connected && !multiconta && (
                  <div className="dark:border-dark-600 dark:bg-dark-800 mt-4 flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2.5 dark:border-emerald-500/20">
                    <BoltIcon className="size-4 shrink-0 text-emerald-500" />
                    <p className="text-xs-plus text-emerald-700 dark:text-emerald-400">
                      {workspace
                        ? `${connector.category === "email" ? "Conta autorizada" : "Workspace autorizado"}: ${workspace}.`
                        : "Sincronização ativa · última atualização há poucos minutos."}
                    </p>
                  </div>
                )}

                {connected &&
                  !multiconta &&
                  (suportaTesteDeConexao(connector.id) ||
                    suportaRessincronizar(connector.id)) && (
                    <div className="mt-3 flex gap-2">
                      {suportaTesteDeConexao(connector.id) && (
                        <TestarConexao conectorId={connector.id} className="flex-1" />
                      )}
                      {suportaRessincronizar(connector.id) && (
                        <Ressincronizar conectorId={connector.id} className="flex-1" />
                      )}
                    </div>
                  )}

                {connected && multiconta && (
                  <ContasDoConector
                    connector={connector}
                    contas={
                      contas.length > 0
                        ? contas
                        : [
                            {
                              contaRef: "",
                              conta: workspace,
                              connectedAt: "",
                              hasCredentials: true,
                              credenciais,
                            },
                          ]
                    }
                    onEditar={(conta) => onEditarCredenciais(conta)}
                    onAdicionar={onAdicionarConta}
                  />
                )}

                {connected && connector.id === "google-drive" && (
                  <BotaoImportarDoDrive />
                )}

                {connector.id === "telegram" && <TelegramSection />}

                {/* Quais credenciais estão guardadas. Os valores não voltam do
                    servidor, então listamos só os rótulos dos campos. */}
                {connected && !multiconta && exigeCredenciais(connector.id) && (
                  <div className="dark:border-dark-600 dark:bg-dark-800 mt-4 rounded-lg border border-gray-200 bg-gray-50 px-3 py-3">
                    <p className="dark:text-dark-200 text-xs font-semibold tracking-wider text-gray-500 uppercase">
                      Credenciais
                    </p>
                    {credenciais && credenciais.campos.length > 0 ? (
                      <ul className="mt-2 space-y-1">
                        {credenciais.campos.map((campoId) => (
                          <li
                            key={campoId}
                            className="dark:text-dark-100 text-xs-plus flex items-center gap-2 text-gray-600"
                          >
                            <CheckIcon className="size-3.5 shrink-0 text-emerald-500" />
                            {labelDoCampo(connector.id, campoId)}
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="dark:text-dark-300 text-xs-plus mt-1 text-gray-500">
                        Conectado sem credenciais guardadas neste servidor.
                      </p>
                    )}
                    <Button
                      variant="outlined"
                      className="text-xs-plus mt-3 h-9 w-full rounded-lg"
                      onClick={() => onEditarCredenciais()}
                    >
                      Atualizar credenciais
                    </Button>
                  </div>
                )}

                <div className="mt-5">
                  <p className="dark:text-dark-200 text-xs font-semibold tracking-wider text-gray-500 uppercase">
                    Ações e permissões
                  </p>
                  <ul className="mt-3 space-y-2">
                    {connector.permissions.map((p) => (
                      <li key={p} className="flex items-start gap-2.5">
                        <span className="dark:bg-dark-600 bg-primary-50 dark:bg-primary-500/15 mt-0.5 grid size-5 shrink-0 place-items-center rounded-lg">
                          <CheckIcon className="text-primary-600 dark:text-primary-400 size-3.5" />
                        </span>
                        <span className="dark:text-dark-100 text-sm text-gray-600">
                          {p}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              </ScrollShadow>

              {/* Rodapé (Telegram desconectado conecta pelo código, no corpo) */}
              {!(connector.id === "telegram" && !connected) && (
              <div className="dark:border-dark-600 shrink-0 border-t border-gray-200 px-5 py-4">
                <Button
                  color={connected ? "error" : "primary"}
                  variant={connected ? "outlined" : "filled"}
                  className="h-10 w-full gap-1.5 rounded-lg"
                  onClick={onToggle}
                >
                  {connected ? (
                    multiconta && contas.length > 1 ? (
                      "Desconectar todas as contas"
                    ) : (
                      "Desconectar"
                    )
                  ) : (
                    <>
                      <PlusIcon className="size-4.5" />
                      Conectar integração
                    </>
                  )}
                </Button>
              </div>
              )}
            </>
          )}
        </TransitionChild>
      </Dialog>
    </Transition>
  );
}

// ----------------------------------------------------------------------

/**
 * Formulário de credenciais do conector.
 *
 * Os campos vêm de `conector-credenciais.ts` — cada provedor pede o que o
 * painel dele fornece (Client ID/Secret no Google, Tenant/Client na Microsoft,
 * Phone Number ID e token na Meta). Só o servidor guarda os valores, e ele
 * nunca os devolve: reabrir o formulário mostra os campos em branco, com a
 * lista do que já está preenchido no painel do conector.
 */
function CredenciaisModal({
  connector,
  conta,
  jaPreenchidos,
  close,
  onSaved,
}: {
  connector: Connector | null;
  /** Conta sendo editada (IMAP com várias contas); null = conta nova. */
  conta: string | null;
  /** Ids dos campos já guardados no servidor (para rotular a atualização). */
  jaPreenchidos: string[];
  close: () => void;
  onSaved: (status: ConectorStatus) => void;
}) {
  const spec = connector ? credenciaisDoConector(connector.id) : undefined;
  // Nasce só com os valores padrão a cada montagem: o formulário nunca é
  // pré-carregado com os valores atuais porque o servidor não os devolve — por
  // design. Quem troca a instância é a `key` no call site, o que dispensa
  // efeito de reset. Editando uma conta, o usuário já vem preenchido.
  const [valores, setValores] = useState<Record<string, string>>(() => {
    const iniciais: Record<string, string> = {};
    for (const c of spec?.campos ?? []) {
      if (c.padrao !== undefined) iniciais[c.id] = c.padrao;
    }
    if (conta && spec?.campos.some((c) => c.id === "usuario")) {
      iniciais.usuario = conta;
    }
    return iniciais;
  });
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  if (!connector || !spec) return null;

  const atualizando = jaPreenchidos.length > 0 || !!conta;

  const mudar = (campoId: string, valor: string) => {
    setValores((prev) => {
      const next = { ...prev, [campoId]: valor };
      // Trocar o preset preenche os campos dele (Proton Bridge → 127.0.0.1…).
      if (spec.presetCampo === campoId && spec.presets?.[valor]) {
        Object.assign(next, spec.presets[valor]);
      }
      return next;
    });
  };

  const salvar = async () => {
    setErro(null);

    const faltando = spec.campos.filter(
      (c) => c.obrigatorio && !(valores[c.id] ?? "").trim(),
    );
    if (faltando.length > 0) {
      setErro(`Preencha: ${faltando.map((c) => c.label).join(", ")}.`);
      return;
    }

    // URL é conferida aqui para o erro aparecer no campo certo, em vez de voltar
    // como 400 genérico do servidor.
    const urlInvalida = spec.campos.find((c) => {
      const v = (valores[c.id] ?? "").trim();
      if (c.tipo !== "url" || !v) return false;
      try {
        return !/^https?:$/.test(new URL(v).protocol);
      } catch {
        return true;
      }
    });
    if (urlInvalida) {
      setErro(`${urlInvalida.label}: informe uma URL http(s) válida.`);
      return;
    }

    const numeroInvalido = spec.campos.find((c) => {
      const v = (valores[c.id] ?? "").trim();
      if (c.tipo !== "numero" || !v) return false;
      const n = Number(v);
      return !Number.isInteger(n) || n < 1 || n > 65535;
    });
    if (numeroInvalido) {
      setErro(`${numeroInvalido.label}: informe um número entre 1 e 65535.`);
      return;
    }

    const campos: Record<string, string> = {};
    for (const c of spec.campos) {
      const v = (valores[c.id] ?? "").trim();
      if (v) campos[c.id] = v;
    }

    setSalvando(true);
    try {
      const status = await salvarCredenciaisConectorApi(connector.id, campos, conta);
      onSaved(status);
      toast.success(
        atualizando
          ? `Credenciais do ${connector.name} atualizadas.`
          : `${connector.name} conectado.`,
      );
      close();
    } catch (err) {
      setErro(mensagemErro(err, "Não foi possível salvar as credenciais."));
    } finally {
      setSalvando(false);
    }
  };

  return (
    <Transition appear show={!!connector} as={Fragment}>
      <Dialog
        as="div"
        className="fixed inset-0 z-100 flex flex-col items-center justify-center overflow-hidden px-4 py-6 sm:px-5"
        onClose={() => {
          if (!salvando) close();
        }}
      >
        <TransitionChild
          as={Fragment}
          enter="ease-out duration-300"
          enterFrom="opacity-0"
          enterTo="opacity-100"
          leave="ease-in duration-200"
          leaveFrom="opacity-100"
          leaveTo="opacity-0"
        >
          <div className="absolute inset-0 bg-gray-900/50 transition-opacity dark:bg-black/40" />
        </TransitionChild>

        <TransitionChild
          as={Fragment}
          enter="ease-out duration-300"
          enterFrom="opacity-0"
          enterTo="opacity-100"
          leave="ease-in duration-200"
          leaveFrom="opacity-100"
          leaveTo="opacity-0"
        >
          <DialogPanel className="scrollbar-sm dark:bg-dark-700 relative max-h-[90vh] w-full max-w-md overflow-y-auto rounded-lg bg-white px-5 py-6">
            <div className="flex items-start gap-3">
              <ConnectorLogo connector={connector} />
              <div className="min-w-0">
                <DialogTitle className="dark:text-dark-100 text-base font-semibold text-gray-800">
                  {atualizando
                    ? `Atualizar credenciais · ${connector.name}`
                    : `Conectar ${connector.name}`}
                </DialogTitle>
                <p className="dark:text-dark-300 mt-1 text-sm text-gray-500">
                  {spec.origem}
                </p>
              </div>
            </div>

            {spec.aviso && (
              <div className="dark:border-warning/30 dark:bg-warning/10 mt-4 flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5">
                <ExclamationTriangleIcon className="mt-0.5 size-4 shrink-0 text-amber-500" />
                <p className="dark:text-dark-100 text-xs-plus text-gray-700">{spec.aviso}</p>
              </div>
            )}

            <div className="mt-5 space-y-4">
              {spec.campos.map((campo) => (
                <label key={campo.id} className="block text-sm">
                  {campo.tipo === "booleano" ? (
                    <span className="dark:text-dark-200 flex items-center gap-2 font-medium text-gray-600">
                      <input
                        type="checkbox"
                        checked={(valores[campo.id] ?? "") === "sim"}
                        onChange={(e) => mudar(campo.id, e.target.checked ? "sim" : "")}
                        className="form-checkbox dark:border-dark-450 size-4 rounded border-gray-300"
                      />
                      {campo.label}
                    </span>
                  ) : (
                    <span className="dark:text-dark-200 mb-1 flex items-center gap-1.5 font-medium text-gray-600">
                      {campo.label}
                      {!campo.obrigatorio && campo.tipo !== "opcoes" && (
                        <span className="dark:text-dark-300 text-tiny font-normal text-gray-400">
                          (opcional)
                        </span>
                      )}
                    </span>
                  )}
                  {campo.tipo === "opcoes" ? (
                    <select
                      value={valores[campo.id] ?? ""}
                      onChange={(e) => mudar(campo.id, e.target.value)}
                      className="form-select dark:border-dark-450 dark:bg-dark-700 dark:text-dark-100 focus:border-primary-500 w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
                    >
                      {(campo.opcoes ?? []).map((o) => (
                        <option key={o.valor} value={o.valor}>
                          {o.label}
                        </option>
                      ))}
                    </select>
                  ) : campo.tipo === "booleano" ? null : (
                    <input
                      type={campo.tipo === "senha" ? "password" : "text"}
                      inputMode={
                        campo.tipo === "url"
                          ? "url"
                          : campo.tipo === "numero"
                            ? "numeric"
                            : undefined
                      }
                      value={valores[campo.id] ?? ""}
                      onChange={(e) => mudar(campo.id, e.target.value)}
                      placeholder={campo.placeholder}
                      autoComplete="off"
                      spellCheck={false}
                      className="form-input dark:border-dark-450 dark:bg-dark-700 dark:text-dark-100 focus:border-primary-500 w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
                    />
                  )}
                  {campo.ajuda && (
                    <span className="dark:text-dark-300 text-tiny mt-1 block text-gray-400">
                      {campo.ajuda}
                    </span>
                  )}
                </label>
              ))}
            </div>

            {erro && <p className="text-error mt-3 text-sm">{erro}</p>}

            <div className="mt-5 flex items-center justify-end gap-2">
              <Button variant="outlined" onClick={close} disabled={salvando}>
                Cancelar
              </Button>
              <Button color="primary" onClick={salvar} disabled={salvando}>
                {salvando
                  ? "Salvando…"
                  : atualizando
                    ? "Salvar credenciais"
                    : "Conectar"}
              </Button>
            </div>

            <p className="dark:text-dark-300 mt-3 inline-flex items-center gap-1 text-xs text-gray-400">
              <ShieldCheckIcon className="size-4" />
              Credenciais criptografadas no servidor e nunca exibidas de volta
            </p>
          </DialogPanel>
        </TransitionChild>
      </Dialog>
    </Transition>
  );
}
