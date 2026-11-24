-- Eficiência de agentes e tokens: medição de cache, raciocínio, latência e
-- atribuição por execução/etapa/agente. Só colunas novas (anuláveis ou com
-- default): nenhuma linha existente muda de significado.

-- AlterTable
ALTER TABLE "decisoes_modelo_ia"
  ADD COLUMN "tokensCacheLeitura" INTEGER,
  ADD COLUMN "tokensCacheEscrita" INTEGER,
  ADD COLUMN "tokensRaciocinio" INTEGER,
  ADD COLUMN "latenciaMs" INTEGER,
  ADD COLUMN "etapa" TEXT,
  ADD COLUMN "agente" TEXT,
  ADD COLUMN "agentePai" TEXT,
  ADD COLUMN "chamadasFerramenta" INTEGER;

-- AlterTable
ALTER TABLE "execucoes"
  ADD COLUMN "tokensCacheLeitura" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "chamadasIa" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "custoEstimadoUsd" DECIMAL(12,6);

-- AlterTable
ALTER TABLE "etapas_execucao"
  ADD COLUMN "reaproveitada" BOOLEAN NOT NULL DEFAULT false;

-- CreateIndex
CREATE INDEX "decisoes_modelo_ia_empresaId_criadoEm_idx" ON "decisoes_modelo_ia"("empresaId", "criadoEm");
