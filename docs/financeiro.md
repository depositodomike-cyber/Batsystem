# Financeiro (Financial Intelligence)

Contas pessoais do dono do Oracle via **Meu Pluggy**, somente leitura. O Oracle
lê o que o Meu Pluggy já consolidou, grava no banco local, calcula indicadores
de forma determinística e expõe tudo na área **Financeiro**, no Resumo Matinal
(opcional) e nas ferramentas do Alfred.

## Configuração (uma vez)

1. Crie a conta gratuita em <https://meu.pluggy.ai> e conecte seus bancos lá
   (até 5 conexões; cada banco é autorizado separadamente).
2. Entre em <https://dashboard.pluggy.ai> **com a mesma conta** e crie uma aplicação.
3. Em *Aplicações › sua aplicação*: copie o **Client ID** e gere o **Client
   Secret** (só aparece na geração; vale 180 dias).
4. Se a aplicação usa seleção personalizada de conectores, ative o conector
   **MeuPluggy** em *Customização › Conectores* (grupo Pessoal).
5. Em *Aplicações › sua aplicação › Demo*: *Conectar conta* → **MeuPluggy** →
   login com a conta do Meu Pluggy. Cada banco vira um **item**.
   - Para testar antes com dados sintéticos: conector **Sandbox (Pluggy Bank)**,
     usuário `user-ok`, senha `password-ok`, MFA `123456`.
6. Em *Itens conectados*, copie o **Item ID** de cada item.
7. Credenciais no Oracle:
   - **Servidor/dev**: `PLUGGY_CLIENT_ID` e `PLUGGY_CLIENT_SECRET` no `ts/api/.env`
     (veja `.env.example`) e reinicie a API.
   - **Oracle Desktop**: Financeiro › Configurações › *Credenciais da Pluggy*
     (gravadas só no computador, cifradas com DPAPI; diálogo nativo confirma).
8. Em Financeiro, cole o Item ID e clique **Conectar** (ou defina
   `PLUGGY_ITEM_ID=id1,id2` — vira conexão do dono na primeira consulta).

| Variável | Obrigatória | Uso |
|---|---|---|
| `PLUGGY_CLIENT_ID` | sim | Client ID da aplicação |
| `PLUGGY_CLIENT_SECRET` | sim | Client Secret (180 dias) |
| `PLUGGY_API_URL` | não | padrão `https://api.pluggy.ai` |
| `PLUGGY_ITEM_ID` | não | semente de conexões (vírgulas), só para o dono |

Nada disso vai ao navegador. O Item ID é guardado cifrado (`ENCRYPTION_KEY`).

## O que o Meu Pluggy entrega (e o que não)

Validado na documentação oficial em 2026-11-28:

- **Disponível**: itens (status, consentimento), contas (corrente, poupança,
  cartão com limite/vencimento), transações (`/v2/transactions`, cursor, até 12
  meses), investimentos (quando o banco fornece), faturas de cartão (só alguns
  bancos — Inter PF, Itaú Cartões).
- **Não disponível no plano gratuito**: `category` e `merchant` das transações
  (Pro) — por isso a categorização é do Oracle; `metadata` de investimentos.
- **Sem refresh manual**: o Meu Pluggy atualiza cada banco 1x/24 h; `PATCH
  /items` não serve. O Oracle só relê. `GET /v2/items` dá 403 → os Item IDs
  precisam ser guardados.
- **`/v2/transactions`** (validado com Sandbox e MeuPluggy/Nubank em 2026-11-29):
  até 500 por página; **não aceita `pageSize`** (400); o `next` vem como sufixo
  `?accountId=…&after=…` para colar no caminho, e não como cursor puro.
  A API às vezes responde 502/504 na primeira chamada: o cliente repete.
- **Webhooks** exigem URL HTTPS pública: não usados (Oracle é local-first).
- **Autorização** do Meu Pluggy dura 1 ano; expirada/revogada, as listas voltam
  vazias e o Oracle mantém o histórico local, marcando a conexão.
- Empréstimos/financiamentos (LOANS) não confirmados para o conector MeuPluggy:
  não exibidos. Pagamentos (Pix, transferência) dependem de contratação
  comercial e **não** fazem parte desta integração.

## Arquitetura

```
ts/api/src/financeiro/
  provedores/provedor-financeiro.ts   contrato interno (só leitura) + ErroProvedor
  provedores/pluggy/                  cliente HTTP, esquemas zod, tradução Pluggy → Oracle
  sincronizacao.service.ts            fluxo idempotente, trava por conexão
  motor/                              funções puras: categorização, transferências,
                                      recorrência, indicadores, projeção, alertas
  analise.service.ts                  aplica o motor e grava recorrências/snapshot/projeções
  financeiro.service.ts               consultas e operações (sempre empresaId + usuarioId)
  integracoes-financeiro.service.ts   Resumo Matinal (bloco por regra) e Insights (opt-in)
  auditoria-financeira.service.ts     RegistroFinanceiro (sem valores/descrições)
ts/api/src/orquestrador/ferramentas/financeiro.ts   ferramentas do Alfred
ts/demo/src/app/pages/ceo/financeiro/               área Financeiro (6 seções)
```

### Sincronização

Dispara: botão *Sincronizar*; abrir a tela com dado > 6 h (uma vez, sem
polling); colar um Item ID. Passos: estado do item → contas (upsert) →
transações (1ª vez 365 dias; depois janela `última − 30 dias`) → faturas →
investimentos → transferências internas → estado final → recalcula
recorrências, snapshot do dia e projeções. Idempotência por
`(usuarioId, provedor, idExterno)`; categoria escolhida à mão nunca é
sobrescrita; pendente que some da janela vira `removida` (fica no histórico).
Falha de rede/5xx: 3 tentativas com espera; 429 respeita `Retry-After`; a
conexão fica `erro` sem perder dados.

### Motor (determinístico, sem IA)

- **Valores** em centavos inteiros; banco em `Decimal(18,2)`; meses no fuso
  `America/Sao_Paulo`.
- **Sinal**: negativo = saiu dinheiro. Cartão: compra positiva na Pluggy vira
  saída.
- **Transferência interna**: mesmo valor, sinal oposto, contas próprias
  diferentes, ≤ 2 dias; aplicação/resgate; pagamento de fatura. Fora de
  receita/despesa.
- **Categorias**: regra aprendida (correção manual) → MCC do cartão →
  palavras-chave. Confiança < 0,6 = *Não categorizada*.
- **Recorrência**: ≥ 3 ocorrências, mediana do intervalo em 7/14/26–35/350–380
  dias com desvio baixo, variação de valor ≤ 15 %, série ainda ativa. Parcelas
  vêm do banco (`installmentNumber/totalInstallments`). Critérios gravados.
- **Projeção 7/15/30/90**: saldo das contas + recorrências previstas − gasto
  variável médio (90 dias) − faturas que vencem na janela. Premissas e
  confiança junto; nunca apresentada como garantia.
- Todo número da API vem marcado `observado` ou `estimado`.

### Endpoints (`/financeiro`, JWT, escopo do titular)

`GET status` · `GET/POST conexoes` · `DELETE conexoes/:id` · `POST sincronizar` ·
`POST conexoes/:id/sincronizar` · `GET contas` · `GET transacoes` (de, ate,
contaId, categoriaId|nenhuma, tipo, valorMin/Max absolutos, busca, pagina) ·
`PATCH transacoes/:id/categoria` · `GET/POST categorias` · `GET resumo?mes=` ·
`GET gastos-por-categoria` · `GET recorrencias` · `GET patrimonio` ·
`GET projecoes` · `GET alertas` · `GET/POST/PATCH/DELETE metas` ·
`GET/PATCH preferencias` · `GET registros` · `POST dados/apagar` (`{confirmacao:"APAGAR"}`).

### Alfred

Ferramentas `financeiro_saldo`, `_contas`, `_transacoes` (máx. 50), `_resumo_mensal`,
`_despesas_por_categoria`, `_recorrencias`, `_projecao`, `_patrimonio` (leitura)
e `financeiro_criar_meta` (escrita interna, com aprovação). Leem só o banco
local, citam a fonte e a idade do dado e avisam quando está velho (> 12 h).
Sem conexão, devolvem erro explicável — nunca números inventados.

### Integrações

- **Resumo Matinal**: bloco `financeiro` opcional (alertas + frase por regra,
  sem IA, sem extrato). Sem conexão ou desligado, o briefing não muda.
- **Insights**: opt-in (*Gerar insights financeiros*). Após sincronizar com
  novidades, só indicadores agregados vão ao `gerarDeMaterial` com origem
  `Financeiro`.
- **Tarefas/Agenda**: botões nos alertas reaproveitam `criarTarefaDoInsight` e
  `useAgendarDoInsight` (módulos inalterados).
- **Radar**: não existe como módulo no Oracle; os *Alertas financeiros* cobrem
  fatura vencendo, saldo projetado baixo, gasto acima da média, recorrência
  nova, consentimento expirando, dado velho.
- **Knowledge Sphere**: não alterada (é montada de wikilinks do vault). Próximo
  passo possível: notas com tags de instituições/categorias.

## Autonomia (níveis)

1. **Observação** (padrão) — consulta e análise.
2. **Organização** — metas, orçamentos, tarefas, lembretes.
3. **Preparação** — *não implementado* (montar operação para aprovação).
4. **Execução** — *não implementado* (operação pré-autorizada).

O nível só muda na interface, pelo titular. O backend recusa 3 e 4; nenhuma
ferramenta altera permissões ou o nível. O contrato `ProvedorFinanceiro` não
tem métodos que movem dinheiro: operações futuras entram numa interface
separada com autorização do titular, idempotência, auditoria e confirmação do
provedor.

## Privacidade (LGPD: necessidade, finalidade, transparência, segurança)

- Segredos só no backend (env ou DPAPI no desktop); Item ID cifrado.
- Número de conta: só os 4 últimos dígitos.
- Logs e `registros_financeiros` sem valores, descrições ou números.
- Isolamento por `empresaId + usuarioId` em toda consulta; conexão de um
  titular não é lida por outro.
- *Apagar dados* remove conexões, contas, transações, metas e preferências do
  Oracle (a revogação no banco/Meu Pluggy é feita em meu.pluggy.ai).

## Reversão da migration `20261128180000_financeiro`

O Prisma não tem *down*. Para desfazer (apaga os dados financeiros):

```sql
DROP TABLE IF EXISTS "registros_financeiros", "preferencias_financeiras", "metas_financeiras",
  "faturas_cartao", "investimentos_financeiros", "projecoes_financeiras", "snapshots_financeiros",
  "recorrencias_financeiras", "regras_categoria_financeira", "transacoes_financeiras",
  "categorias_financeiras", "contas_financeiras", "conexoes_financeiras" CASCADE;
DROP TYPE IF EXISTS "NivelAutonomiaFinanceira", "OrigemCategoriaFinanceira", "StatusTransacaoFinanceira",
  "TipoTransacaoFinanceira", "TipoContaFinanceira", "StatusConexaoFinanceira", "ProvedorFinanceiroCode";
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261128180000_financeiro';
```
