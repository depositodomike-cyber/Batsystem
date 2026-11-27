-- Evento de agenda que a IA sugere marcar a partir do insight.

-- AlterTable
ALTER TABLE "insights" ADD COLUMN "agendaSugerida" JSONB;
