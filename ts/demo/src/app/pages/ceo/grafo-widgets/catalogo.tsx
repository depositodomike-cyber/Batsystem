import type { ComponentType } from "react";

import type { TipoWidget } from "./tipos";
import type { CorpoWidgetProps } from "./widgets/util";
import { AgendaWidget } from "./widgets/Agenda";
import { ConsumoWidget } from "./widgets/Consumo";
import { EmailsWidget } from "./widgets/Emails";
import { FinanceiroWidget } from "./widgets/Financeiro";
import { InsightsWidget } from "./widgets/Insights";
import { NotasWidget } from "./widgets/Notas";
import { ResumoMatinalWidget } from "./widgets/ResumoMatinal";
import { TarefasWidget } from "./widgets/Tarefas";
import { TokensWidget } from "./widgets/Tokens";

/** Corpo de cada tipo de widget. Metadados ficam em `definicoes.ts`. */
export const CORPOS: Record<TipoWidget, ComponentType<CorpoWidgetProps>> = {
  emails: EmailsWidget,
  agenda: AgendaWidget,
  insights: InsightsWidget,
  resumo: ResumoMatinalWidget,
  notas: NotasWidget,
  tarefas: TarefasWidget,
  tokens: TokensWidget,
  consumo: ConsumoWidget,
  financeiro: FinanceiroWidget,
};
