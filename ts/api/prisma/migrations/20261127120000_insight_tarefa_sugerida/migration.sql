-- Tarefa que a IA sugere criar a partir do insight (título pronto para o To-Do).

-- AlterTable
ALTER TABLE "insights" ADD COLUMN "tarefaSugerida" TEXT;
