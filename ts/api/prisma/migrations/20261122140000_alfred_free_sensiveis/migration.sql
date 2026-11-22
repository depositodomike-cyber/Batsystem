-- Alfred Free: política de dados sensíveis por usuário (aditiva).
CREATE TYPE "PoliticaSensiveisFree" AS ENUM ('perguntar', 'bloquear', 'livre');

ALTER TABLE "preferencias_modelo_ia" ADD COLUMN "freeSensiveis" "PoliticaSensiveisFree" NOT NULL DEFAULT 'perguntar';
