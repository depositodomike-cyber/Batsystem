// ----------------------------------------------------------------------
// Configurações → Voz → Trilha do bom dia.
//
// Escolhe a música do Spotify que começa junto com o "bom dia" do Resumo
// Matinal: baixinha enquanto o Oracle fala, volta ao volume normal quando ele
// termina e continua tocando. A preferência fica no Perfil Pessoal (servidor),
// então vale na web e no Oracle Desktop.
//
// O Oracle comanda o app do Spotify (Spotify Connect): é preciso conta
// Premium e o Spotify aberto em algum aparelho.
// ----------------------------------------------------------------------

import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useLocation } from "react-router";
import { toast } from "sonner";
import { MagnifyingGlassIcon, MusicalNoteIcon, XMarkIcon } from "@heroicons/react/24/outline";

import { Button, Spinner } from "@/components/ui";
import { Input } from "@/components/ui/Form";
import { getCurrentProduct } from "@/app/navigation/ceoOs";
import { ponteDesktop } from "@/utils/desktop";
import { fetchConectoresApi, getOauthAuthorizeUrlApi } from "@/services/api/conectores";
import {
  VOLUME_FALA_PADRAO,
  buscarSpotifyApi,
  lerTrilhaBomDiaApi,
  salvarTrilhaBomDiaApi,
  tocarSpotifyApi,
  volumeSpotifyApi,
  type ItemSpotify,
  type TrilhaBomDia,
} from "@/services/api/spotify";
import { SectionCard, ToggleRow } from "./configuracoes-ui";

/** Quanto o teste toca no volume da fala antes de subir. */
const TESTE_MS = 5000;

function mensagem(err: unknown, fallback: string): string {
  if (err && typeof err === "object" && "message" in err) {
    const m = (err as { message: unknown }).message;
    if (Array.isArray(m) && typeof m[0] === "string") return m[0];
    if (typeof m === "string" && m) return m;
  }
  return fallback;
}

export function TrilhaBomDiaSection() {
  const { pathname } = useLocation();
  const product = getCurrentProduct(pathname);
  const [carregando, setCarregando] = useState(true);
  const [conta, setConta] = useState<string | null>(null);
  const [conectado, setConectado] = useState(false);
  const [trilha, setTrilha] = useState<TrilhaBomDia | null>(null);
  const [volumeFala, setVolumeFala] = useState(VOLUME_FALA_PADRAO);
  const [ativa, setAtiva] = useState(true);
  const [busca, setBusca] = useState("");
  const [resultados, setResultados] = useState<ItemSpotify[]>([]);
  const [buscando, setBuscando] = useState(false);
  const [testando, setTestando] = useState(false);
  const testeRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  /**
   * Oracle Desktop com API embutida: há Client ID/Secret do Spotify gravados
   * no app? `null` = não se aplica (navegador, ou app desktop antigo).
   */
  const [credenciaisDesktop, setCredenciaisDesktop] = useState<boolean | null>(null);

  useEffect(() => {
    let vivo = true;
    const ponte = ponteDesktop();
    const credenciais = ponte?.backend.credenciaisConfiguradas
      ? Promise.all([ponte.backend.estado(), ponte.backend.credenciaisConfiguradas()])
          .then(([estado, c]) => (estado?.modo === "embutido" && c ? Boolean(c.spotify) : null))
          .catch(() => null)
      : Promise.resolve(null);
    Promise.all([
      fetchConectoresApi().catch(() => []),
      lerTrilhaBomDiaApi().catch(() => null),
      credenciais,
    ])
      .then(([conectores, t, cred]) => {
        if (!vivo) return;
        setCredenciaisDesktop(cred);
        const s = conectores.find((c) => c.id === "spotify");
        setConectado(Boolean(s?.connected && s.hasCredentials));
        setConta(s?.workspace ?? null);
        setTrilha(t);
        if (t) {
          setVolumeFala(t.volumeFala);
          setAtiva(t.ativa);
        }
      })
      .finally(() => vivo && setCarregando(false));
    return () => {
      vivo = false;
      if (testeRef.current) clearTimeout(testeRef.current);
    };
  }, []);

  const salvar = useCallback(async (nova: TrilhaBomDia | null) => {
    try {
      await salvarTrilhaBomDiaApi(nova);
      setTrilha(nova);
    } catch (err) {
      toast.error(mensagem(err, "Não foi possível salvar a trilha."));
    }
  }, []);

  const conectar = () => {
    getOauthAuthorizeUrlApi("spotify")
      .then(async (url) => {
        const desktop = ponteDesktop();
        if (desktop) {
          if (!(await desktop.abrirExterno(url))) throw new Error("Não foi possível abrir o navegador.");
          toast("Conclua a autorização do Spotify no navegador e volte aqui.");
          return;
        }
        window.location.href = url;
      })
      .catch((err) => toast.error(mensagem(err, "Não foi possível iniciar a autorização do Spotify.")));
  };

  const buscar = (e?: React.FormEvent) => {
    e?.preventDefault();
    const q = busca.trim();
    if (!q) return;
    setBuscando(true);
    buscarSpotifyApi(q)
      .then(setResultados)
      .catch((err) => toast.error(mensagem(err, "A busca no Spotify falhou.")))
      .finally(() => setBuscando(false));
  };

  const escolher = (item: ItemSpotify) => {
    setResultados([]);
    setBusca("");
    void salvar({
      uri: item.uri,
      nome: item.nome,
      artista: item.artista,
      capa: item.capa,
      volumeFala,
      ativa: true,
    });
    setAtiva(true);
  };

  const testar = async () => {
    if (!trilha) return;
    setTestando(true);
    try {
      const r = await tocarSpotifyApi(trilha.uri, volumeFala);
      if (!r.ok) {
        toast.error(r.mensagem);
        setTestando(false);
        return;
      }
      toast(`Tocando em ${r.dispositivo} no volume da fala…`);
      const depois =
        r.volumeAnterior !== null && r.volumeAnterior > volumeFala ? r.volumeAnterior : 60;
      testeRef.current = setTimeout(() => {
        void volumeSpotifyApi(depois).finally(() => setTestando(false));
      }, TESTE_MS);
    } catch (err) {
      toast.error(mensagem(err, "O Spotify não respondeu."));
      setTestando(false);
    }
  };

  return (
    <SectionCard
      titulo="Trilha do bom dia"
      descricao="Uma música do Spotify que começa junto com o “bom dia” do Resumo Matinal: baixinha enquanto o Oracle fala e no volume normal quando ele termina."
    >
      {carregando ? (
        <div className="flex justify-center py-6">
          <Spinner className="size-6" />
        </div>
      ) : !conectado && credenciaisDesktop === false ? (
        <CredenciaisSpotifyDesktop onSalvo={() => setCredenciaisDesktop(true)} />
      ) : !conectado ? (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="dark:text-dark-300 text-sm text-gray-600">
            Conecte a sua conta Spotify (Premium) para escolher a música. O Oracle toca no app
            do Spotify aberto no seu computador ou celular.
          </p>
          <div className="flex gap-2">
            <Button color="primary" onClick={conectar}>
              Conectar Spotify
            </Button>
            {credenciaisDesktop ? (
              <button
                type="button"
                onClick={() => setCredenciaisDesktop(false)}
                className="self-center text-xs text-gray-500 underline"
              >
                Trocar credenciais do app
              </button>
            ) : (
              <Link to={`/${product.code}/conectores`} className="self-center text-xs text-gray-500 underline">
                Ver em Conectores
              </Link>
            )}
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          <p className="dark:text-dark-300 text-xs text-gray-500">
            Spotify conectado{conta ? ` como ${conta}` : ""}. Deixe o app do Spotify aberto para a
            trilha tocar.
          </p>

          {trilha ? (
            <div className="dark:border-dark-500 flex items-center gap-3 rounded-xl border border-gray-200 p-3">
              {trilha.capa ? (
                <img src={trilha.capa} alt="" className="size-12 rounded-md object-cover" />
              ) : (
                <div className="dark:bg-dark-600 grid size-12 place-items-center rounded-md bg-gray-100">
                  <MusicalNoteIcon className="size-6 text-gray-400" />
                </div>
              )}
              <div className="min-w-0 flex-1">
                <p className="dark:text-dark-100 truncate text-sm font-medium text-gray-800">
                  {trilha.nome}
                </p>
                <p className="dark:text-dark-300 truncate text-xs text-gray-500">{trilha.artista}</p>
              </div>
              <Button variant="outlined" onClick={() => void testar()} disabled={testando}>
                {testando ? "Testando…" : "Testar"}
              </Button>
              <Button
                variant="flat"
                isIcon
                title="Remover a trilha"
                onClick={() => void salvar(null)}
              >
                <XMarkIcon className="size-4" />
              </Button>
            </div>
          ) : (
            <p className="dark:text-dark-300 text-sm text-gray-600">
              Nenhuma música escolhida. Busque uma faixa ou playlist abaixo.
            </p>
          )}

          <form onSubmit={buscar} className="flex gap-2">
            <Input
              className="flex-1"
              placeholder="Buscar música ou playlist no Spotify"
              value={busca}
              onChange={(e) => setBusca(e.target.value)}
              prefix={<MagnifyingGlassIcon className="size-4" />}
            />
            <Button type="submit" disabled={buscando || !busca.trim()}>
              {buscando ? <Spinner className="size-4" /> : "Buscar"}
            </Button>
          </form>

          {resultados.length > 0 && (
            <ul className="dark:divide-dark-500 dark:border-dark-500 max-h-72 divide-y divide-gray-100 overflow-y-auto rounded-xl border border-gray-200">
              {resultados.map((item) => (
                <li key={item.uri}>
                  <button
                    type="button"
                    onClick={() => escolher(item)}
                    className="dark:hover:bg-dark-600 flex w-full items-center gap-3 px-3 py-2 text-left hover:bg-gray-50"
                  >
                    {item.capa ? (
                      <img src={item.capa} alt="" className="size-9 rounded object-cover" />
                    ) : (
                      <div className="dark:bg-dark-600 grid size-9 place-items-center rounded bg-gray-100">
                        <MusicalNoteIcon className="size-4 text-gray-400" />
                      </div>
                    )}
                    <div className="min-w-0 flex-1">
                      <p className="dark:text-dark-100 truncate text-sm text-gray-800">{item.nome}</p>
                      <p className="dark:text-dark-300 truncate text-xs text-gray-500">
                        {item.tipo === "playlist" ? "Playlist · " : ""}
                        {item.artista}
                      </p>
                    </div>
                  </button>
                </li>
              ))}
            </ul>
          )}

          {trilha && (
            <div className="dark:divide-dark-500 divide-y divide-gray-100">
              <ToggleRow
                nome="Tocar no bom dia"
                descricao="Quando o Resumo Matinal começa a ser lido (“Oracle, bom dia”), a trilha começa junto."
                checked={ativa}
                onChange={(v) => {
                  setAtiva(v);
                  void salvar({ ...trilha, ativa: v, volumeFala });
                }}
              />
              <div className="py-3">
                <label className="dark:text-dark-100 flex items-center justify-between text-sm font-medium text-gray-800">
                  Volume da música enquanto o Oracle fala
                  <span className="dark:text-dark-300 text-xs text-gray-500">{volumeFala}%</span>
                </label>
                <input
                  type="range"
                  min={0}
                  max={100}
                  step={5}
                  value={volumeFala}
                  onChange={(e) => setVolumeFala(Number(e.target.value))}
                  onMouseUp={() => void salvar({ ...trilha, ativa, volumeFala })}
                  onKeyUp={() => void salvar({ ...trilha, ativa, volumeFala })}
                  onTouchEnd={() => void salvar({ ...trilha, ativa, volumeFala })}
                  className="mt-2 w-full accent-[#1db954]"
                  aria-label="Volume da música enquanto o Oracle fala"
                />
                <p className="dark:text-dark-300 mt-1 text-xs text-gray-500">
                  Ao terminar, a música volta ao volume que estava antes e continua tocando.
                </p>
              </div>
            </div>
          )}
        </div>
      )}
    </SectionCard>
  );
}

// ----------------------------------------------------------------------
// Oracle Desktop: credenciais do app Spotify gravadas SÓ no computador
// (backend.bin, cifrado pelo Windows), sem importar o ambiente de dev nem
// trocar o banco. O app pede confirmação num diálogo nativo e reinicia o
// servidor do Oracle; os valores nunca voltam para a interface.

const REDIRECT_SPOTIFY = "http://127.0.0.1:3001/conectores/musica/spotify/callback";

function CredenciaisSpotifyDesktop({ onSalvo }: { onSalvo: () => void }) {
  const [clientId, setClientId] = useState("");
  const [clientSecret, setClientSecret] = useState("");
  const [salvando, setSalvando] = useState(false);

  const salvar = async (e: React.FormEvent) => {
    e.preventDefault();
    const ponte = ponteDesktop();
    if (!ponte?.backend.salvarCredenciais) {
      toast.error("Atualize o Oracle Desktop para configurar o Spotify.");
      return;
    }
    setSalvando(true);
    try {
      const r = await ponte.backend.salvarCredenciais("spotify", {
        clientId: clientId.trim(),
        clientSecret: clientSecret.trim(),
      });
      if (r?.ok) {
        setClientSecret("");
        toast.success(r.mensagem);
        onSalvo();
      } else if (r && r.mensagem !== "Cancelado.") {
        toast.error(r.mensagem);
      }
    } catch {
      toast.error("Não foi possível guardar as credenciais neste computador.");
    } finally {
      setSalvando(false);
    }
  };

  return (
    <form onSubmit={(e) => void salvar(e)} className="space-y-4">
      <div className="dark:text-dark-200 space-y-1.5 text-sm text-gray-600">
        <p className="dark:text-dark-100 font-medium text-gray-800">Primeiro, crie o app do Oracle no Spotify (uma vez só):</p>
        <ol className="list-decimal space-y-1 pl-5">
          <li>
            Abra{" "}
            <button
              type="button"
              className="text-primary-600 underline"
              onClick={() => void ponteDesktop()?.abrirExterno("https://developer.spotify.com/dashboard")}
            >
              developer.spotify.com/dashboard
            </button>{" "}
            e crie um app marcando a <b>Web API</b>.
          </li>
          <li>
            Em <b>Redirect URIs</b>, cadastre:{" "}
            <code className="dark:bg-dark-600 rounded bg-gray-100 px-1 py-0.5 text-xs select-all">{REDIRECT_SPOTIFY}</code>
          </li>
          <li>
            Em <b>User Management</b>, adicione o e-mail da sua conta Spotify (Premium).
          </li>
          <li>Copie o Client ID e o Client Secret para os campos abaixo.</li>
        </ol>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <Input
          label="Client ID"
          value={clientId}
          onChange={(e) => setClientId(e.target.value)}
          autoComplete="off"
          spellCheck={false}
        />
        <Input
          label="Client Secret"
          type="password"
          value={clientSecret}
          onChange={(e) => setClientSecret(e.target.value)}
          autoComplete="off"
          spellCheck={false}
        />
      </div>
      <p className="dark:text-dark-300 text-xs text-gray-500">
        Ficam guardados só neste computador, cifrados pelo Windows. O servidor do Oracle reinicia por alguns
        segundos; o banco e os seus dados não mudam.
      </p>
      <div className="flex justify-end">
        <Button type="submit" color="primary" disabled={salvando || !clientId.trim() || !clientSecret.trim()}>
          {salvando ? "Salvando…" : "Salvar credenciais"}
        </Button>
      </div>
    </form>
  );
}
