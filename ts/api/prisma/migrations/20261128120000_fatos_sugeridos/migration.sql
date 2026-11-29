-- Memória que aprende: fatos/preferências sugeridos a partir das conversas.

-- CreateEnum
CREATE TYPE "FatoSugeridoStatus" AS ENUM ('pendente', 'aceito', 'descartado');

-- CreateTable
CREATE TABLE "fatos_sugeridos" (
    "id" TEXT NOT NULL,
    "empresaId" TEXT NOT NULL,
    "usuarioId" TEXT NOT NULL,
    "conversaId" TEXT,
    "tipo" TEXT NOT NULL,
    "texto" TEXT NOT NULL,
    "status" "FatoSugeridoStatus" NOT NULL DEFAULT 'pendente',
    "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "atualizadoEm" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "fatos_sugeridos_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "fatos_sugeridos_usuarioId_status_criadoEm_idx" ON "fatos_sugeridos"("usuarioId", "status", "criadoEm");
