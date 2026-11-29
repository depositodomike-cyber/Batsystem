import type { ComponentType, SVGProps } from "react";
import {
  BanknotesIcon,
  BoltIcon,
  CalendarDaysIcon,
  ChartBarIcon,
  ClipboardDocumentCheckIcon,
  EnvelopeIcon,
  LightBulbIcon,
  PencilSquareIcon,
  SunIcon,
} from "@heroicons/react/24/outline";

import type { ConfigWidget, Tamanho, TipoWidget } from "./tipos";

/** Ajuste individual de uma instância, mostrado no menu do cabeçalho. */
export interface OpcaoWidget {
  chave: string;
  rotulo: string;
}

export interface DefinicaoWidget {
  tipo: TipoWidget;
  titulo: string;
  descricao: string;
  Icone: ComponentType<SVGProps<SVGSVGElement>>;
  padrao: Tamanho;
  min: Tamanho;
  max: Tamanho;
  /** Abaixo desta altura o widget mostra só a visão resumida. */
  alturaResumo: number;
  configPadrao: ConfigWidget;
  opcoes?: OpcaoWidget[];
}

/**
 * Catálogo dos widgets operacionais do Grafo (metadados; os componentes estão
 * em `catalogo.tsx`). Remover um widget da tela nunca o tira daqui.
 */
export const DEFINICOES: Record<TipoWidget, DefinicaoWidget> = {
  emails: {
    tipo: "emails",
    titulo: "E-mails importantes",
    descricao: "Prioridades do Resumo e não lidos da caixa principal",
    Icone: EnvelopeIcon,
    padrao: { w: 320, h: 300 },
    min: { w: 240, h: 140 },
    max: { w: 560, h: 640 },
    alturaResumo: 170,
    configPadrao: { soNaoLidos: true },
    opcoes: [{ chave: "soNaoLidos", rotulo: "Só não lidos da caixa" }],
  },
  agenda: {
    tipo: "agenda",
    titulo: "Agenda",
    descricao: "Próximos compromissos do calendário",
    Icone: CalendarDaysIcon,
    padrao: { w: 300, h: 280 },
    min: { w: 220, h: 130 },
    max: { w: 520, h: 640 },
    alturaResumo: 160,
    configPadrao: { incluirAmanha: true },
    opcoes: [{ chave: "incluirAmanha", rotulo: "Incluir amanhã" }],
  },
  insights: {
    tipo: "insights",
    titulo: "Insights",
    descricao: "Insights recentes da IA",
    Icone: LightBulbIcon,
    padrao: { w: 320, h: 280 },
    min: { w: 240, h: 130 },
    max: { w: 560, h: 640 },
    alturaResumo: 160,
    configPadrao: { soNaoLidos: true },
    opcoes: [{ chave: "soNaoLidos", rotulo: "Só não lidos" }],
  },
  resumo: {
    tipo: "resumo",
    titulo: "Resumo Matinal",
    descricao: "Síntese e destaques do resumo de hoje",
    Icone: SunIcon,
    padrao: { w: 340, h: 300 },
    min: { w: 240, h: 140 },
    max: { w: 600, h: 680 },
    alturaResumo: 180,
    configPadrao: {},
  },
  notas: {
    tipo: "notas",
    titulo: "Últimas notas",
    descricao: "Notas editadas mais recentemente",
    Icone: PencilSquareIcon,
    padrao: { w: 300, h: 260 },
    min: { w: 220, h: 130 },
    max: { w: 520, h: 640 },
    alturaResumo: 160,
    configPadrao: {},
  },
  tarefas: {
    tipo: "tarefas",
    titulo: "Tarefas",
    descricao: "To-Do em aberto, por prazo e prioridade",
    Icone: ClipboardDocumentCheckIcon,
    padrao: { w: 300, h: 280 },
    min: { w: 220, h: 130 },
    max: { w: 520, h: 640 },
    alturaResumo: 160,
    configPadrao: { soAlta: false },
    opcoes: [{ chave: "soAlta", rotulo: "Só prioridade alta" }],
  },
  tokens: {
    tipo: "tokens",
    titulo: "Uso do Oracle",
    descricao: "Tokens consumidos em 1h, 24h, 7d e 30d",
    Icone: BoltIcon,
    padrao: { w: 280, h: 200 },
    min: { w: 200, h: 96 },
    max: { w: 480, h: 360 },
    alturaResumo: 190,
    configPadrao: {},
  },
  consumo: {
    tipo: "consumo",
    titulo: "Consumo de tokens",
    descricao: "Gráfico de entrada × saída por período",
    Icone: ChartBarIcon,
    padrao: { w: 340, h: 240 },
    min: { w: 240, h: 160 },
    max: { w: 640, h: 480 },
    alturaResumo: 0,
    configPadrao: {},
  },
  financeiro: {
    tipo: "financeiro",
    titulo: "Financeiro",
    descricao: "Saldo, mês corrente e alertas das contas do Meu Pluggy",
    Icone: BanknotesIcon,
    padrao: { w: 320, h: 300 },
    min: { w: 240, h: 96 },
    max: { w: 560, h: 640 },
    alturaResumo: 150,
    configPadrao: { ocultarValores: false },
    opcoes: [{ chave: "ocultarValores", rotulo: "Ocultar valores" }],
  },
};

export const LISTA_DEFINICOES = Object.values(DEFINICOES);
