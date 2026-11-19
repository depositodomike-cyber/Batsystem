-- Várias contas por conector de e-mail (duas caixas Gmail, contas IMAP /
-- Proton Mail Bridge). A unicidade passa a incluir a conta: (empresaId,
-- connectorId, titular, contaRef). Nada é apagado.

-- 1. Coluna nova ("" = conexão única, como antes).
ALTER TABLE "empresa_conectores" ADD COLUMN     "contaRef" TEXT NOT NULL DEFAULT '';

-- 2. Conexões de e-mail que já existiam: a conta é o e-mail autorizado
--    (teamName), em minúsculas. Agenda e Drive continuam com "".
UPDATE "empresa_conectores"
SET "contaRef" = lower(trim("teamName"))
WHERE "connectorId" IN ('gmail', 'outlook', 'imap')
  AND "teamName" IS NOT NULL;

-- 3. Troca da unicidade.
DROP INDEX "empresa_conectores_empresaId_connectorId_titular_key";

CREATE UNIQUE INDEX "empresa_conectores_empresaId_connectorId_titular_contaRef_key" ON "empresa_conectores"("empresaId", "connectorId", "titular", "contaRef");
