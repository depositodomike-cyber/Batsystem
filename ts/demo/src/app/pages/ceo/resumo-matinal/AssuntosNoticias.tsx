// ----------------------------------------------------------------------
// Escolha dos assuntos das "notícias do mundo" do Resumo Matinal. Fica no
// Perfil Pessoal (categoria `noticias`), por usuário; o servidor transforma
// cada assunto em uma busca no Google Notícias ao gerar o briefing.
// ----------------------------------------------------------------------

import { useEffect, useState } from "react";
import clsx from "clsx";
import { toast } from "sonner";
import { CheckIcon, XMarkIcon } from "@heroicons/react/24/outline";

import { Button, Input, Spinner } from "@/components/ui";
import { ASSUNTOS_NOTICIAS } from "@/services/api/briefing";
import { obterPerfilApi, salvarCategoriaPerfilApi } from "@/services/api/perfil";

export function AssuntosNoticias({ onFechar, onSalvo }: { onFechar: () => void; onSalvo: () => void }) {
  const [carregando, setCarregando] = useState(true);
  const [salvando, setSalvando] = useState(false);
  const [assuntos, setAssuntos] = useState<string[]>([]);
  const [cidade, setCidade] = useState("");
  const [cidadePerfil, setCidadePerfil] = useState("");

  useEffect(() => {
    let vivo = true;
    obterPerfilApi()
      .then((r) => {
        if (!vivo) return;
        setAssuntos(r.dados.noticias?.assuntos ?? []);
        setCidade(r.dados.noticias?.cidade ?? "");
        setCidadePerfil(r.dados.basico?.cidade ?? "");
      })
      .catch(() => toast.error("Não foi possível ler suas preferências de notícias."))
      .finally(() => vivo && setCarregando(false));
    return () => {
      vivo = false;
    };
  }, []);

  const alternar = (id: string) =>
    setAssuntos((a) => (a.includes(id) ? a.filter((x) => x !== id) : [...a, id]));

  const seguranca = assuntos.includes("seguranca");
  const faltaCidade = seguranca && !cidade.trim() && !cidadePerfil.trim();

  const salvar = async () => {
    if (faltaCidade) {
      toast.error("Informe sua cidade para receber notícias de segurança local.");
      return;
    }
    setSalvando(true);
    try {
      await salvarCategoriaPerfilApi("noticias", { assuntos, cidade: cidade.trim() });
      toast.success("Assuntos salvos. Atualizando o resumo…");
      onSalvo();
    } catch {
      toast.error("Não foi possível salvar os assuntos.");
    } finally {
      setSalvando(false);
    }
  };

  return (
    <div className="dark:border-dark-600 dark:bg-dark-700 mt-4 rounded-2xl border border-gray-200 bg-white p-4">
      <div className="flex items-start gap-2">
        <div>
          <h3 className="dark:text-dark-50 text-sm font-semibold text-gray-800">Assuntos das notícias do mundo</h3>
          <p className="dark:text-dark-300 mt-0.5 text-xs text-gray-500">
            Marque quantos quiser. Sem nenhum marcado, as notícias seguem os interesses do seu Perfil Pessoal.
          </p>
        </div>
        <button
          type="button"
          onClick={onFechar}
          title="Fechar"
          className="dark:text-dark-300 dark:hover:bg-dark-600 ml-auto rounded-md p-1 text-gray-400 hover:bg-gray-100"
        >
          <XMarkIcon className="size-4" />
        </button>
      </div>

      {carregando ? (
        <div className="flex justify-center py-6">
          <Spinner className="size-5" />
        </div>
      ) : (
        <>
          <div className="mt-3 flex flex-wrap gap-2" role="group" aria-label="Assuntos das notícias">
            {ASSUNTOS_NOTICIAS.map((a) => {
              const ativo = assuntos.includes(a.id);
              return (
                <button
                  key={a.id}
                  type="button"
                  role="checkbox"
                  aria-checked={ativo}
                  onClick={() => alternar(a.id)}
                  className={clsx(
                    "inline-flex items-center gap-1 rounded-full border px-3 py-1 text-xs font-medium transition-colors",
                    ativo
                      ? "border-primary-600 bg-primary-600/10 text-primary-700 dark:border-primary-400 dark:text-primary-300"
                      : "dark:border-dark-500 dark:text-dark-200 dark:hover:bg-dark-600 border-gray-300 text-gray-600 hover:bg-gray-50",
                  )}
                >
                  {ativo && <CheckIcon className="size-3.5" />}
                  {a.rotulo}
                </button>
              );
            })}
          </div>

          {seguranca && (
            <div className="mt-3 max-w-sm">
              <Input
                label="Cidade para segurança local"
                value={cidade}
                onChange={(e) => setCidade(e.target.value)}
                placeholder={cidadePerfil || "Ex.: Campinas"}
                description={
                  cidadePerfil
                    ? `Em branco, usa a cidade do seu Perfil (${cidadePerfil}).`
                    : "Sua cidade ainda não está no Perfil; informe aqui."
                }
              />
            </div>
          )}

          <div className="mt-4 flex justify-end gap-2">
            <Button variant="outlined" onClick={onFechar} disabled={salvando}>
              Cancelar
            </Button>
            <Button color="primary" onClick={() => void salvar()} disabled={salvando || faltaCidade}>
              {salvando ? "Salvando…" : "Salvar e atualizar"}
            </Button>
          </div>
        </>
      )}
    </div>
  );
}
