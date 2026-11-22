-- Layout de tela por usuário (widgets flutuantes do Grafo). Só CREATE —
-- nenhuma tabela existente é alterada.

-- CreateTable
CREATE TABLE "layouts_tela" (
    "id" TEXT NOT NULL,
    "empresaId" TEXT NOT NULL,
    "usuarioId" TEXT NOT NULL,
    "tela" TEXT NOT NULL,
    "dados" JSONB NOT NULL DEFAULT '{}',
    "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "atualizadoEm" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "layouts_tela_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "layouts_tela_usuarioId_tela_key" ON "layouts_tela"("usuarioId", "tela");

-- CreateIndex
CREATE INDEX "layouts_tela_empresaId_idx" ON "layouts_tela"("empresaId");
