import { Module } from '@nestjs/common';
import { CryptoService } from '@/ai/crypto';
import { FinanceiroController } from './financeiro.controller';
import { FinanceiroService } from './financeiro.service';
import { SincronizacaoFinanceiraService } from './sincronizacao.service';
import { AnaliseFinanceiraService } from './analise.service';
import { AuditoriaFinanceiraService } from './auditoria-financeira.service';
import { IntegracoesFinanceiroService } from './integracoes-financeiro.service';
import { PluggyProvedor } from './provedores/pluggy/pluggy.provedor';
import { PROVEDOR_FINANCEIRO } from './provedores/provedor-financeiro';

/**
 * Financial Intelligence: conexões Meu Pluggy (somente leitura), sincronização
 * idempotente, motor determinístico (categorias, recorrências, indicadores,
 * projeções, alertas) e as pontes opcionais com Resumo Matinal e Insights.
 * Não depende do AiModule (o AiModule é que importa este, para o briefing).
 */
@Module({
  controllers: [FinanceiroController],
  providers: [
    CryptoService,
    PluggyProvedor,
    { provide: PROVEDOR_FINANCEIRO, useExisting: PluggyProvedor },
    AuditoriaFinanceiraService,
    AnaliseFinanceiraService,
    SincronizacaoFinanceiraService,
    FinanceiroService,
    IntegracoesFinanceiroService,
  ],
  exports: [FinanceiroService, AnaliseFinanceiraService, IntegracoesFinanceiroService, SincronizacaoFinanceiraService],
})
export class FinanceiroModule {}
