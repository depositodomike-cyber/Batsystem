// ----------------------------------------------------------------------
// Perfil Pessoal › sugestões da memória que aprende.
//
// O que o usuário diz com clareza o servidor guarda sozinho
// (ts/api/src/perfil/memoria-aprendida.service.ts). Aqui ficam só as DÚVIDAS:
// itens deduzidos ou que contradizem algo guardado (aceitos, substituem o
// antigo). O usuário guarda (como está ou editado) ou descarta; descartado não
// volta a ser sugerido.
// ----------------------------------------------------------------------

import { useEffect, useState } from "react";
import { toast } from "sonner";
import { CheckIcon, PencilSquareIcon, XMarkIcon } from "@heroicons/react/24/outline";

import { Badge, Button } from "@/components/ui";
import { Input } from "@/components/ui/Form";
import {
  aceitarSugestaoPerfilApi,
  descartarSugestaoPerfilApi,
  listarSugestoesPerfilApi,
  type PerfilDados,
  type SugestaoFato,
} from "@/services/api/perfil";
import { SectionCard } from "../configuracoes-ui";
import { ROTULO_TIPO_APRENDIDO } from "./rotulos";


export function SugestoesAprendidas({ onAceito }: { onAceito: (dados: PerfilDados) => void }) {
  const [sugestoes, setSugestoes] = useState<SugestaoFato[]>([]);
  const [editando, setEditando] = useState<{ id: string; texto: string } | null>(null);
  const [ocupado, setOcupado] = useState<string | null>(null);

  useEffect(() => {
    let vivo = true;
    listarSugestoesPerfilApi()
      .then((s) => vivo && setSugestoes(s))
      .catch(() => undefined);
    return () => {
      vivo = false;
    };
  }, []);

  if (!sugestoes.length) return null;

  const tirar = (id: string) => setSugestoes((l) => l.filter((x) => x.id !== id));

  const aceitar = async (s: SugestaoFato, texto?: string) => {
    setOcupado(s.id);
    try {
      const r = await aceitarSugestaoPerfilApi(s.id, texto ? { texto } : {});
      tirar(s.id);
      setEditando(null);
      onAceito(r.dados);
      toast.success("Guardado no seu perfil.");
    } catch {
      toast.error("Não foi possível guardar agora.");
    } finally {
      setOcupado(null);
    }
  };

  const descartar = async (s: SugestaoFato) => {
    setOcupado(s.id);
    try {
      await descartarSugestaoPerfilApi(s.id);
      tirar(s.id);
    } catch {
      toast.error("Não foi possível descartar agora.");
    } finally {
      setOcupado(null);
    }
  };

  return (
    <SectionCard
      titulo="O Oracle ficou em dúvida"
      descricao="O que você diz com clareza o Oracle já guarda sozinho. Estes ele deduziu ou mudam algo guardado: confirme se deve lembrar."
    >
      <ul className="space-y-3">
        {sugestoes.map((s) => (
          <li
            key={s.id}
            className="dark:border-dark-500 flex flex-col gap-2 rounded-xl border border-gray-200 p-3 sm:flex-row sm:items-center"
          >
            <Badge variant="soft" color={s.tipo === "preferencia" ? "info" : "neutral"} className="shrink-0 self-start rounded-full sm:self-center">
              {ROTULO_TIPO_APRENDIDO[s.tipo] ?? "Fato"}
            </Badge>
            {editando?.id === s.id ? (
              <Input
                value={editando.texto}
                maxLength={200}
                autoFocus
                onChange={(e) => setEditando({ id: s.id, texto: e.target.value })}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && editando.texto.trim()) void aceitar(s, editando.texto.trim());
                  if (e.key === "Escape") setEditando(null);
                }}
                className="min-w-0 flex-1"
              />
            ) : (
              <div className="min-w-0 flex-1">
                <p className="dark:text-dark-100 text-sm text-gray-700">{s.texto}</p>
                {s.substitui && (
                  <p className="dark:text-dark-300 mt-0.5 text-xs text-gray-500">
                    Substitui: <span className="line-through">{s.substitui}</span>
                  </p>
                )}
              </div>
            )}
            <div className="flex shrink-0 gap-1.5">
              <Button
                variant="soft"
                color="primary"
                className="gap-1 rounded-lg"
                disabled={ocupado === s.id || (editando?.id === s.id && !editando.texto.trim())}
                onClick={() => void aceitar(s, editando?.id === s.id ? editando.texto.trim() : undefined)}
              >
                <CheckIcon className="size-4" /> {s.substitui ? "Atualizar" : "Guardar"}
              </Button>
              {editando?.id !== s.id && (
                <Button
                  variant="flat"
                  isIcon
                  className="size-8 rounded-lg"
                  title="Editar antes de guardar"
                  disabled={ocupado === s.id}
                  onClick={() => setEditando({ id: s.id, texto: s.texto })}
                >
                  <PencilSquareIcon className="size-4" />
                </Button>
              )}
              <Button
                variant="flat"
                isIcon
                className="size-8 rounded-lg"
                title="Descartar"
                disabled={ocupado === s.id}
                onClick={() => void descartar(s)}
              >
                <XMarkIcon className="size-4" />
              </Button>
            </div>
          </li>
        ))}
      </ul>
    </SectionCard>
  );
}
