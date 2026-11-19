-- Ambiente local: apps que o dono aprovou fechar sem perguntar de novo (aditiva).
ALTER TABLE "politicas_desktop" ADD COLUMN "fecharSemPerguntar" TEXT[] DEFAULT ARRAY[]::TEXT[];
