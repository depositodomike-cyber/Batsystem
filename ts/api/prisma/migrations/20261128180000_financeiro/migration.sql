-- Financial Intelligence (Financeiro): conexões Meu Pluggy, contas, transações,
-- categorias, recorrências, snapshots, projeções, metas, preferências e auditoria.
-- Só cria objetos novos; nenhuma tabela existente é alterada. Reversão: docs/financeiro.md.

-- CreateEnum
CREATE TYPE "ProvedorFinanceiroCode" AS ENUM ('pluggy');

-- CreateEnum
CREATE TYPE "StatusConexaoFinanceira" AS ENUM ('pendente', 'ativa', 'sincronizando', 'desatualizada', 'erro', 'expirada', 'revogada');

-- CreateEnum
CREATE TYPE "TipoContaFinanceira" AS ENUM ('corrente', 'poupanca', 'cartao_credito', 'outra');

-- CreateEnum
CREATE TYPE "TipoTransacaoFinanceira" AS ENUM ('receita', 'despesa', 'transferencia_interna', 'pagamento_fatura');

-- CreateEnum
CREATE TYPE "StatusTransacaoFinanceira" AS ENUM ('confirmada', 'pendente', 'removida');

-- CreateEnum
CREATE TYPE "OrigemCategoriaFinanceira" AS ENUM ('regra', 'manual', 'nenhuma');

-- CreateEnum
CREATE TYPE "NivelAutonomiaFinanceira" AS ENUM ('observacao', 'organizacao', 'preparacao', 'execucao');

-- CreateTable
CREATE TABLE "conexoes_financeiras" (
    "id" TEXT NOT NULL,
    "empresaId" TEXT NOT NULL,
    "usuarioId" TEXT NOT NULL,
    "provedor" "ProvedorFinanceiroCode" NOT NULL DEFAULT 'pluggy',
    "idExternoCifrado" TEXT NOT NULL,
    "idExternoHash" TEXT NOT NULL,
    "nomeInstituicao" TEXT,
    "status" "StatusConexaoFinanceira" NOT NULL DEFAULT 'pendente',
    "detalheStatus" TEXT,
    "consentimentoExpiraEm" TIMESTAMP(3),
    "atualizadoNoProvedor" TIMESTAMP(3),
    "ultimaSincronizacao" TIMESTAMP(3),
    "ultimoErro" TEXT,
    "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "atualizadoEm" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "conexoes_financeiras_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "contas_financeiras" (
    "id" TEXT NOT NULL,
    "empresaId" TEXT NOT NULL,
    "usuarioId" TEXT NOT NULL,
    "conexaoId" TEXT NOT NULL,
    "provedor" "ProvedorFinanceiroCode" NOT NULL DEFAULT 'pluggy',
    "idExterno" TEXT NOT NULL,
    "nome" TEXT NOT NULL,
    "tipo" "TipoContaFinanceira" NOT NULL,
    "moeda" TEXT NOT NULL DEFAULT 'BRL',
    "saldo" DECIMAL(18,2) NOT NULL,
    "numeroMascarado" TEXT,
    "dadosCredito" JSONB,
    "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "atualizadoEm" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "contas_financeiras_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "transacoes_financeiras" (
    "id" TEXT NOT NULL,
    "empresaId" TEXT NOT NULL,
    "usuarioId" TEXT NOT NULL,
    "contaId" TEXT NOT NULL,
    "provedor" "ProvedorFinanceiroCode" NOT NULL DEFAULT 'pluggy',
    "idExterno" TEXT NOT NULL,
    "descricao" TEXT NOT NULL,
    "descricaoNormalizada" TEXT NOT NULL,
    "valor" DECIMAL(18,2) NOT NULL,
    "moeda" TEXT NOT NULL DEFAULT 'BRL',
    "tipo" "TipoTransacaoFinanceira" NOT NULL,
    "status" "StatusTransacaoFinanceira" NOT NULL,
    "data" TIMESTAMP(3) NOT NULL,
    "categoriaId" TEXT,
    "categoriaOrigem" "OrigemCategoriaFinanceira" NOT NULL DEFAULT 'nenhuma',
    "confianca" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "parcela" INTEGER,
    "totalParcelas" INTEGER,
    "mcc" TEXT,
    "origemDados" JSONB NOT NULL DEFAULT '{}',
    "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "atualizadoEm" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "transacoes_financeiras_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "categorias_financeiras" (
    "id" TEXT NOT NULL,
    "empresaId" TEXT,
    "usuarioId" TEXT,
    "chave" TEXT,
    "nome" TEXT NOT NULL,
    "tipo" TEXT NOT NULL,
    "paiId" TEXT,
    "origem" TEXT NOT NULL DEFAULT 'sistema',
    "personalizada" BOOLEAN NOT NULL DEFAULT false,
    "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "categorias_financeiras_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "regras_categoria_financeira" (
    "id" TEXT NOT NULL,
    "empresaId" TEXT NOT NULL,
    "usuarioId" TEXT NOT NULL,
    "padrao" TEXT NOT NULL,
    "categoriaId" TEXT NOT NULL,
    "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "atualizadoEm" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "regras_categoria_financeira_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "recorrencias_financeiras" (
    "id" TEXT NOT NULL,
    "empresaId" TEXT NOT NULL,
    "usuarioId" TEXT NOT NULL,
    "chave" TEXT NOT NULL,
    "descricao" TEXT NOT NULL,
    "categoriaId" TEXT,
    "tipo" TEXT NOT NULL,
    "valorMedio" DECIMAL(18,2) NOT NULL,
    "periodicidadeDias" INTEGER NOT NULL,
    "ultimaOcorrencia" TIMESTAMP(3) NOT NULL,
    "proximaPrevista" TIMESTAMP(3) NOT NULL,
    "ocorrencias" INTEGER NOT NULL,
    "confianca" DOUBLE PRECISION NOT NULL,
    "criterios" JSONB NOT NULL DEFAULT '{}',
    "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "atualizadoEm" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "recorrencias_financeiras_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "snapshots_financeiros" (
    "id" TEXT NOT NULL,
    "empresaId" TEXT NOT NULL,
    "usuarioId" TEXT NOT NULL,
    "data" TIMESTAMP(3) NOT NULL,
    "saldoConsolidado" DECIMAL(18,2) NOT NULL,
    "investimentos" DECIMAL(18,2) NOT NULL,
    "obrigacoes" DECIMAL(18,2) NOT NULL,
    "patrimonio" DECIMAL(18,2) NOT NULL,
    "receitasMes" DECIMAL(18,2) NOT NULL,
    "despesasMes" DECIMAL(18,2) NOT NULL,
    "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "snapshots_financeiros_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "projecoes_financeiras" (
    "id" TEXT NOT NULL,
    "empresaId" TEXT NOT NULL,
    "usuarioId" TEXT NOT NULL,
    "horizonteDias" INTEGER NOT NULL,
    "saldoInicial" DECIMAL(18,2) NOT NULL,
    "saldoProjetado" DECIMAL(18,2) NOT NULL,
    "premissas" JSONB NOT NULL DEFAULT '[]',
    "confianca" DOUBLE PRECISION NOT NULL,
    "geradaEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "projecoes_financeiras_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "investimentos_financeiros" (
    "id" TEXT NOT NULL,
    "empresaId" TEXT NOT NULL,
    "usuarioId" TEXT NOT NULL,
    "conexaoId" TEXT NOT NULL,
    "provedor" "ProvedorFinanceiroCode" NOT NULL DEFAULT 'pluggy',
    "idExterno" TEXT NOT NULL,
    "nome" TEXT NOT NULL,
    "tipo" TEXT NOT NULL,
    "subtipo" TEXT,
    "saldo" DECIMAL(18,2) NOT NULL,
    "moeda" TEXT NOT NULL DEFAULT 'BRL',
    "dataReferencia" TIMESTAMP(3),
    "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "atualizadoEm" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "investimentos_financeiros_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "faturas_cartao" (
    "id" TEXT NOT NULL,
    "empresaId" TEXT NOT NULL,
    "usuarioId" TEXT NOT NULL,
    "contaId" TEXT NOT NULL,
    "provedor" "ProvedorFinanceiroCode" NOT NULL DEFAULT 'pluggy',
    "idExterno" TEXT NOT NULL,
    "vencimento" TIMESTAMP(3) NOT NULL,
    "total" DECIMAL(18,2) NOT NULL,
    "minimo" DECIMAL(18,2),
    "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "atualizadoEm" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "faturas_cartao_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "metas_financeiras" (
    "id" TEXT NOT NULL,
    "empresaId" TEXT NOT NULL,
    "usuarioId" TEXT NOT NULL,
    "tipo" TEXT NOT NULL DEFAULT 'meta',
    "titulo" TEXT NOT NULL,
    "valorAlvo" DECIMAL(18,2) NOT NULL,
    "prazo" TIMESTAMP(3),
    "categoriaId" TEXT,
    "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "atualizadoEm" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "metas_financeiras_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "preferencias_financeiras" (
    "id" TEXT NOT NULL,
    "empresaId" TEXT NOT NULL,
    "usuarioId" TEXT NOT NULL,
    "nivelAutonomia" "NivelAutonomiaFinanceira" NOT NULL DEFAULT 'observacao',
    "insightsAutomaticos" BOOLEAN NOT NULL DEFAULT false,
    "incluirNoResumoMatinal" BOOLEAN NOT NULL DEFAULT true,
    "limiteAlertaSaldo" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "atualizadoEm" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "preferencias_financeiras_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "registros_financeiros" (
    "id" TEXT NOT NULL,
    "empresaId" TEXT NOT NULL,
    "usuarioId" TEXT NOT NULL,
    "conexaoId" TEXT,
    "evento" TEXT NOT NULL,
    "detalhes" JSONB NOT NULL DEFAULT '{}',
    "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "registros_financeiros_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "conexoes_financeiras_empresaId_usuarioId_idx" ON "conexoes_financeiras"("empresaId", "usuarioId");

-- CreateIndex
CREATE UNIQUE INDEX "conexoes_financeiras_usuarioId_idExternoHash_key" ON "conexoes_financeiras"("usuarioId", "idExternoHash");

-- CreateIndex
CREATE INDEX "contas_financeiras_conexaoId_idx" ON "contas_financeiras"("conexaoId");

-- CreateIndex
CREATE UNIQUE INDEX "contas_financeiras_usuarioId_provedor_idExterno_key" ON "contas_financeiras"("usuarioId", "provedor", "idExterno");

-- CreateIndex
CREATE INDEX "transacoes_financeiras_usuarioId_data_idx" ON "transacoes_financeiras"("usuarioId", "data");

-- CreateIndex
CREATE INDEX "transacoes_financeiras_contaId_data_idx" ON "transacoes_financeiras"("contaId", "data");

-- CreateIndex
CREATE UNIQUE INDEX "transacoes_financeiras_usuarioId_provedor_idExterno_key" ON "transacoes_financeiras"("usuarioId", "provedor", "idExterno");

-- CreateIndex
CREATE UNIQUE INDEX "categorias_financeiras_chave_key" ON "categorias_financeiras"("chave");

-- CreateIndex
CREATE INDEX "categorias_financeiras_usuarioId_idx" ON "categorias_financeiras"("usuarioId");

-- CreateIndex
CREATE UNIQUE INDEX "regras_categoria_financeira_usuarioId_padrao_key" ON "regras_categoria_financeira"("usuarioId", "padrao");

-- CreateIndex
CREATE UNIQUE INDEX "recorrencias_financeiras_usuarioId_chave_key" ON "recorrencias_financeiras"("usuarioId", "chave");

-- CreateIndex
CREATE UNIQUE INDEX "snapshots_financeiros_usuarioId_data_key" ON "snapshots_financeiros"("usuarioId", "data");

-- CreateIndex
CREATE UNIQUE INDEX "projecoes_financeiras_usuarioId_horizonteDias_key" ON "projecoes_financeiras"("usuarioId", "horizonteDias");

-- CreateIndex
CREATE UNIQUE INDEX "investimentos_financeiros_usuarioId_provedor_idExterno_key" ON "investimentos_financeiros"("usuarioId", "provedor", "idExterno");

-- CreateIndex
CREATE UNIQUE INDEX "faturas_cartao_usuarioId_provedor_idExterno_key" ON "faturas_cartao"("usuarioId", "provedor", "idExterno");

-- CreateIndex
CREATE INDEX "metas_financeiras_usuarioId_idx" ON "metas_financeiras"("usuarioId");

-- CreateIndex
CREATE UNIQUE INDEX "preferencias_financeiras_usuarioId_key" ON "preferencias_financeiras"("usuarioId");

-- CreateIndex
CREATE INDEX "registros_financeiros_usuarioId_criadoEm_idx" ON "registros_financeiros"("usuarioId", "criadoEm");

-- AddForeignKey
ALTER TABLE "contas_financeiras" ADD CONSTRAINT "contas_financeiras_conexaoId_fkey" FOREIGN KEY ("conexaoId") REFERENCES "conexoes_financeiras"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "transacoes_financeiras" ADD CONSTRAINT "transacoes_financeiras_contaId_fkey" FOREIGN KEY ("contaId") REFERENCES "contas_financeiras"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "transacoes_financeiras" ADD CONSTRAINT "transacoes_financeiras_categoriaId_fkey" FOREIGN KEY ("categoriaId") REFERENCES "categorias_financeiras"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "regras_categoria_financeira" ADD CONSTRAINT "regras_categoria_financeira_categoriaId_fkey" FOREIGN KEY ("categoriaId") REFERENCES "categorias_financeiras"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "investimentos_financeiros" ADD CONSTRAINT "investimentos_financeiros_conexaoId_fkey" FOREIGN KEY ("conexaoId") REFERENCES "conexoes_financeiras"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "faturas_cartao" ADD CONSTRAINT "faturas_cartao_contaId_fkey" FOREIGN KEY ("contaId") REFERENCES "contas_financeiras"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Categorias do sistema (usuarioId nulo). Ids fixos para o código referenciar.
INSERT INTO "categorias_financeiras" ("id", "chave", "nome", "tipo", "origem", "personalizada") VALUES
  ('catfin_alimentacao',    'alimentacao',    'Alimentação',    'despesa',       'sistema', false),
  ('catfin_transporte',     'transporte',     'Transporte',     'despesa',       'sistema', false),
  ('catfin_moradia',        'moradia',        'Moradia',        'despesa',       'sistema', false),
  ('catfin_saude',          'saude',          'Saúde',          'despesa',       'sistema', false),
  ('catfin_educacao',       'educacao',       'Educação',       'despesa',       'sistema', false),
  ('catfin_lazer',          'lazer',          'Lazer',          'despesa',       'sistema', false),
  ('catfin_compras',        'compras',        'Compras',        'despesa',       'sistema', false),
  ('catfin_assinaturas',    'assinaturas',    'Assinaturas',    'despesa',       'sistema', false),
  ('catfin_transferencias', 'transferencias', 'Transferências', 'transferencia', 'sistema', false),
  ('catfin_receitas',       'receitas',       'Receitas',       'receita',       'sistema', false),
  ('catfin_investimentos',  'investimentos',  'Investimentos',  'investimento',  'sistema', false),
  ('catfin_outros',         'outros',         'Outros',         'despesa',       'sistema', false);
