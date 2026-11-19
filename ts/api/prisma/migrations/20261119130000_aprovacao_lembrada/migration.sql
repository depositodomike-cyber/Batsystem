-- SR-05a: marca a aprovação concedida pela dispensa "não perguntar de novo" (aditiva).
ALTER TABLE "aprovacoes_acao" ADD COLUMN "lembrada" BOOLEAN NOT NULL DEFAULT false;
