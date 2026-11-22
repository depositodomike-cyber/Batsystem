-- CreateEnum
CREATE TYPE "ModoModeloIa" AS ENUM ('fila', 'manual', 'alfred', 'alfred_free');

-- AlterTable
ALTER TABLE "ai_usage" ADD COLUMN     "model" TEXT,
ADD COLUMN     "provider" TEXT;

-- CreateTable
CREATE TABLE "preferencias_modelo_ia" (
    "id" TEXT NOT NULL,
    "usuarioId" TEXT NOT NULL,
    "empresaId" TEXT NOT NULL,
    "modo" "ModoModeloIa" NOT NULL DEFAULT 'fila',
    "connectionId" TEXT,
    "atualizadoEm" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "preferencias_modelo_ia_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "decisoes_modelo_ia" (
    "id" TEXT NOT NULL,
    "empresaId" TEXT NOT NULL,
    "usuarioId" TEXT NOT NULL,
    "execucaoId" TEXT,
    "fonte" TEXT NOT NULL,
    "modo" "ModoModeloIa" NOT NULL,
    "analise" JSONB NOT NULL,
    "candidatos" JSONB NOT NULL,
    "tentativas" JSONB,
    "provider" TEXT,
    "model" TEXT,
    "status" TEXT NOT NULL,
    "motivo" TEXT,
    "tokensEntrada" INTEGER NOT NULL DEFAULT 0,
    "tokensSaida" INTEGER NOT NULL DEFAULT 0,
    "custoEstimadoUsd" DECIMAL(12,6),
    "precoFonte" TEXT,
    "gratuito" BOOLEAN NOT NULL DEFAULT false,
    "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "decisoes_modelo_ia_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "preferencias_modelo_ia_usuarioId_key" ON "preferencias_modelo_ia"("usuarioId");

-- CreateIndex
CREATE INDEX "decisoes_modelo_ia_usuarioId_criadoEm_idx" ON "decisoes_modelo_ia"("usuarioId", "criadoEm");

-- CreateIndex
CREATE INDEX "decisoes_modelo_ia_execucaoId_idx" ON "decisoes_modelo_ia"("execucaoId");

-- AddForeignKey
ALTER TABLE "preferencias_modelo_ia" ADD CONSTRAINT "preferencias_modelo_ia_empresaId_fkey" FOREIGN KEY ("empresaId") REFERENCES "empresas"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "preferencias_modelo_ia" ADD CONSTRAINT "preferencias_modelo_ia_usuarioId_fkey" FOREIGN KEY ("usuarioId") REFERENCES "usuarios"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "decisoes_modelo_ia" ADD CONSTRAINT "decisoes_modelo_ia_empresaId_fkey" FOREIGN KEY ("empresaId") REFERENCES "empresas"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "decisoes_modelo_ia" ADD CONSTRAINT "decisoes_modelo_ia_usuarioId_fkey" FOREIGN KEY ("usuarioId") REFERENCES "usuarios"("id") ON DELETE CASCADE ON UPDATE CASCADE;

