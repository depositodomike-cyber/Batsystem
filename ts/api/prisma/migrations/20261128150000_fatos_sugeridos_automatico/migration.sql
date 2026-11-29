-- Memória que aprende sem clique: o que foi dito com clareza é guardado sozinho
-- (automatico); contradição aponta o item que substitui.

-- AlterTable
ALTER TABLE "fatos_sugeridos" ADD COLUMN     "automatico" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "substitui" TEXT;
