// ----------------------------------------------------------------------
// Aviso da memória que aprende, no chat do Assistente.
//
// O servidor aprende em segundo plano DEPOIS de gravar a resposta
// (ts/api/src/perfil/memoria-aprendida.service.ts), então o resultado chega
// alguns segundos depois. Olhamos duas vezes e avisamos cada item uma vez:
//  - guardado sozinho (o usuário disse com clareza): só informa, com Desfazer;
//  - dúvida (deduzido ou contradição): pergunta, com Guardar / Descartar.
// Ignorar o aviso não perde nada: o guardado fica; a dúvida continua em
// Configurações › Perfil Pessoal.
// ----------------------------------------------------------------------

import { toast } from "sonner";

import {
  aceitarSugestaoPerfilApi,
  aprendizadoRecenteApi,
  descartarSugestaoPerfilApi,
  desfazerAprendidoApi,
  type SugestaoFato,
} from "@/services/api/perfil";
import { sincronizarPerfilNoRepositorio } from "./sincronizar";

/** Já avisadas nesta sessão do app (não repete o toast). */
const avisadas = new Set<string>();
/** Na 1ª olhada, pendências antigas não são "novas": ficam só na página do perfil. */
let primeiraVez = true;
const ESPERAS_MS = [5000, 12000];
const MAX_TOASTS = 3;

function avisarGuardado(s: SugestaoFato) {
  toast(s.tipo === "preferencia" ? "Anotei uma preferência sua" : "Anotei sobre você", {
    description: s.texto,
    duration: 8000,
    action: {
      label: "Desfazer",
      onClick: () => {
        desfazerAprendidoApi(s.id)
          .then((r) => {
            toast("Desfeito. Não vou guardar isso.");
            void sincronizarPerfilNoRepositorio(r.dados);
          })
          .catch(() => toast.error("Não foi possível desfazer agora."));
      },
    },
  });
}

function perguntar(s: SugestaoFato) {
  toast(s.substitui ? "Isso mudou?" : "Devo lembrar disso?", {
    description: s.substitui ? `${s.texto} (antes: ${s.substitui})` : s.texto,
    duration: 15000,
    action: {
      label: s.substitui ? "Atualizar" : "Guardar",
      onClick: () => {
        aceitarSugestaoPerfilApi(s.id)
          .then((r) => {
            toast.success("Guardado no seu perfil.");
            void sincronizarPerfilNoRepositorio(r.dados);
          })
          .catch(() => toast.error("Não foi possível guardar agora."));
      },
    },
    cancel: {
      label: "Não",
      onClick: () => void descartarSugestaoPerfilApi(s.id).catch(() => undefined),
    },
  });
}

async function olhar(): Promise<boolean> {
  let r;
  try {
    r = await aprendizadoRecenteApi();
  } catch {
    return false;
  }
  if (primeiraVez) {
    primeiraVez = false;
    // Pendências de antes desta sessão ficam só na página do perfil.
    const agora = Date.now();
    for (const s of r.pendentes) {
      if (agora - new Date(s.criadoEm).getTime() > 60_000) avisadas.add(s.id);
    }
  }
  const novos = [
    ...r.guardados.filter((s) => !avisadas.has(s.id)).map((s) => ({ s, guardado: true })),
    ...r.pendentes.filter((s) => !avisadas.has(s.id)).map((s) => ({ s, guardado: false })),
  ].slice(0, MAX_TOASTS);
  for (const { s, guardado } of novos) {
    avisadas.add(s.id);
    if (guardado) avisarGuardado(s);
    else perguntar(s);
  }
  return novos.length > 0;
}

/** Chame depois de cada resposta bem-sucedida do Assistente. */
export function avisarAprendizado(): void {
  let i = 0;
  const proxima = () => {
    window.setTimeout(() => {
      void olhar().then((achou) => {
        i += 1;
        if (!achou && i < ESPERAS_MS.length) proxima();
      });
    }, ESPERAS_MS[i] - (i > 0 ? ESPERAS_MS[i - 1] : 0));
  };
  proxima();
}
