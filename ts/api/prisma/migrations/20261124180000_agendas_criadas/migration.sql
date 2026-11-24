-- Agendas (calendários Google) criadas pelo Oracle: só essas podem ser
-- renomeadas/excluídas com o escopo calendar.app.created.

-- CreateTable
CREATE TABLE "agendas_criadas" (
    "id" TEXT NOT NULL,
    "empresaId" TEXT NOT NULL,
    "usuarioId" TEXT NOT NULL,
    "calendarioId" TEXT NOT NULL,
    "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "agendas_criadas_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "agendas_criadas_empresaId_usuarioId_calendarioId_key" ON "agendas_criadas"("empresaId", "usuarioId", "calendarioId");
