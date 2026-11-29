import axios from "@/utils/axios";

// Perfil Pessoal (Configurações do Usuário) — chama /perfil no ts/api.
// O perfil pertence ao usuário logado: o servidor usa o id do JWT, nunca um
// id vindo daqui, e não olha a organização ativa.
//
// Espelho do formato em ts/api/src/perfil/perfil.tipos.ts — mudou lá, mude
// aqui.

export interface FormacaoItem {
  id: string;
  curso: string;
  instituicao: string;
  nivel: string;
  ano: string;
}
export type TipoInteresse =
  | "interesse"
  | "hobby"
  | "atividade"
  | "assunto"
  | "quer-aprender"
  | "quer-experimentar";
export interface InteresseItem {
  id: string;
  nome: string;
  categoria: string;
  tipo: TipoInteresse;
}
export type Horizonte = "curto" | "medio" | "longo";
export interface ObjetivoItem {
  id: string;
  titulo: string;
  descricao: string;
  categoria: string;
  horizonte: Horizonte | "";
  data: string;
  status: string;
  observacoes: string;
}
export interface EstiloVidaItem {
  id: string;
  categoria: string;
  texto: string;
}

export type TipoAprendido = "preferencia" | "fato";
/** Aprendido nas conversas: sugerido pela IA, aceito pelo usuário. */
export interface AprendidoItem {
  id: string;
  tipo: TipoAprendido;
  texto: string;
}

export interface PerfilBasico {
  nomeCompleto: string;
  nomePreferido: string;
  nascimento: string;
  cidade: string;
  estado: string;
  pais: string;
  idiomaPrincipal: string;
  outrosIdiomas: string[];
}
export interface PerfilFormacao {
  formacoes: FormacaoItem[];
  cursos: string[];
  certificacoes: string[];
  areas: string[];
  especialidades: string[];
  habilidadesTecnicas: string[];
  habilidadesComportamentais: string[];
}
export interface PerfilComunicacao {
  idiomaResposta: string;
  tom: string;
  detalhe: string;
  profundidade: string;
  apresentacao: string;
  instrucoes: string;
}

export interface PerfilNoticias {
  assuntos: string[];
  /** Cidade da "segurança local" (vazia = a do Perfil básico). */
  cidade: string;
}

export interface PerfilDados {
  basico?: PerfilBasico;
  formacao?: PerfilFormacao;
  interesses?: { itens: InteresseItem[] };
  comunicacao?: PerfilComunicacao;
  objetivos?: { itens: ObjetivoItem[] };
  estiloVida?: { itens: EstiloVidaItem[] };
  /** Aprendido nas conversas (mais novo primeiro). Entra pelas sugestões abaixo. */
  aprendido?: { itens: AprendidoItem[] };
  /** Assuntos das "notícias do mundo" do Resumo Matinal (ids em ASSUNTOS_NOTICIAS, services/api/briefing.ts). */
  noticias?: PerfilNoticias;
  /** Música do Spotify que toca junto com o "bom dia" do Resumo Matinal. */
  trilhaBomDia?: PerfilTrilhaBomDia;
}

/**
 * Tudo texto, como no servidor: `volumeFala` é "0".."100" e `ativa` é "sim"
 * ou "". Use `lerTrilha`/`gravarTrilha` (services/api/spotify.ts).
 */
export interface PerfilTrilhaBomDia {
  uri: string;
  nome: string;
  artista: string;
  capa: string;
  volumeFala: string;
  ativa: string;
}
export type CategoriaPerfil = keyof PerfilDados;

export interface PerfilResposta {
  dados: PerfilDados;
  atualizadoEm: string | null;
}

export async function obterPerfilApi(): Promise<PerfilResposta> {
  const { data } = await axios.get<PerfilResposta>("/perfil");
  return data;
}

export async function salvarCategoriaPerfilApi<C extends CategoriaPerfil>(
  categoria: C,
  valor: NonNullable<PerfilDados[C]>,
): Promise<PerfilResposta> {
  const { data } = await axios.put<PerfilResposta>(
    `/perfil/${encodeURIComponent(categoria)}`,
    { valor },
  );
  return data;
}

export async function excluirPerfilApi(): Promise<void> {
  await axios.delete("/perfil");
}

/** Tira notas do Perfil Pessoal do índice da IA (só `Personal/Profile/`). */
export async function removerNotasPerfilDoIndiceApi(paths: string[]): Promise<void> {
  await axios.post("/ai/vault/remover", { paths });
}

// ------------------------------------------------- memória que aprende
// Depois de cada resposta do Assistente, o servidor guarda SOZINHO no perfil
// o que o usuário disse com clareza (o chat avisa, com "Desfazer"). Só o que
// é dúvida — deduzido, ou que contradiz algo guardado — vira sugestão aqui.

export interface SugestaoFato {
  id: string;
  tipo: TipoAprendido;
  texto: string;
  conversaId: string | null;
  /** Item guardado que esta sugestão substitui, se aceita. */
  substitui: string | null;
  criadoEm: string;
}

export async function listarSugestoesPerfilApi(): Promise<SugestaoFato[]> {
  const { data } = await axios.get<SugestaoFato[]>("/perfil/sugestoes");
  return data;
}

/** Guardado sozinho nos últimos minutos + o que espera confirmação. */
export async function aprendizadoRecenteApi(): Promise<{ guardados: SugestaoFato[]; pendentes: SugestaoFato[] }> {
  const { data } = await axios.get<{ guardados: SugestaoFato[]; pendentes: SugestaoFato[] }>(
    "/perfil/aprendizado/recente",
  );
  return data;
}

export async function aceitarSugestaoPerfilApi(
  id: string,
  edicao: { texto?: string; tipo?: TipoAprendido } = {},
): Promise<PerfilResposta> {
  const { data } = await axios.post<PerfilResposta>(
    `/perfil/sugestoes/${encodeURIComponent(id)}/aceitar`,
    edicao,
  );
  return data;
}

export async function descartarSugestaoPerfilApi(id: string): Promise<void> {
  await axios.post(`/perfil/sugestoes/${encodeURIComponent(id)}/descartar`);
}

/** Tira do perfil um item guardado sozinho (e devolve o que ele substituiu). */
export async function desfazerAprendidoApi(id: string): Promise<PerfilResposta> {
  const { data } = await axios.post<PerfilResposta>(`/perfil/sugestoes/${encodeURIComponent(id)}/desfazer`);
  return data;
}
