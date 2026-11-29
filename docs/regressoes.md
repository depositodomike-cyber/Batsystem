# Registro de regressões

Todo bug corrigido entra aqui, com o teste que impede que ele volte.
Antes de mexer num arquivo listado, leia a entrada: ela diz o que já quebrou ali e por quê.

O script `node scripts/regressao.mjs` lê este arquivo e avisa quando uma mudança
passa por um arquivo que já teve bug. Para isso, mantenha o formato abaixo
(título `## RG-xx` e as linhas `- Arquivos:` e `- Teste:`).

Se um bug registrado **voltar**, não abra entrada nova: acrescente uma linha em
`- Reincidências:` na entrada existente e descubra por que o teste não pegou.

## Modelo (copie e preencha)

```
## RG-00 — Título curto do sintoma
- Data: AAAA-MM-DD
- Sintoma: o que o usuário viu.
- Causa: por que aconteceu (a raiz, não o remendo).
- Correção: commit/PR e o que mudou.
- Arquivos: caminho/a.ts, caminho/b.tsx
- Teste: caminho/a.spec.ts › "nome do teste"
- Reincidências: (nenhuma)
```

---

<!-- Entradas novas abaixo, a mais recente primeiro. -->

## RG-03 — Financeiro: conta real (MeuPluggy) não sincronizava — "A Pluggy recusou a requisição (HTTP 400)"
- Data: 2026-11-29
- Sintoma: com o Sandbox funcionava; ao conectar o MeuPluggy (Nubank), a sincronização falhava com HTTP 400 e nenhuma movimentação aparecia.
- Causa: em `/v2/transactions` o campo `next` não é um cursor puro, é um sufixo pronto (`?accountId=…&after=…`) que deve ser colado no caminho. O Oracle o mandava dentro de `after=`, e a Pluggy respondia "Invalid cursor". O Sandbox tinha uma página só, então a segunda página nunca era pedida; o teste antigo usava cursor puro, formato que a API real não devolve.
- Correção: `listarTransacoes` cola `next` no caminho quando começa com `?` (sem repetir filtros); URL completa (mesmo host) e cursor puro continuam aceitos.
- Arquivos: ts/api/src/financeiro/provedores/pluggy/pluggy.provedor.ts
- Teste: ts/api/src/financeiro/provedores/pluggy/pluggy.spec.ts › "RG-03: next vem como sufixo \"?accountId=…&after=…\" e é colado no caminho"
- Reincidências: (nenhuma)

## RG-02 — Financeiro: sincronização falhava com "A Pluggy recusou a requisição (HTTP 400)"
- Data: 2026-11-28
- Sintoma: ao conectar o item Sandbox, a conexão ficava "Conexão adicionada, ainda sem dados" com erro HTTP 400.
- Causa: a chamada a `/v2/transactions` mandava `pageSize=500`; esse endpoint (paginado por cursor) recusa o parâmetro ("Query parameter 'pageSize' is not accepted by this endpoint"). O teste antigo usava um fetch falso que aceitava qualquer parâmetro.
- Correção: `listarTransacoes` envia só `accountId`, `dateFrom`, `dateTo` e `after`. O fetch falso do teste agora recusa parâmetros fora dessa lista, como a API real.
- Arquivos: ts/api/src/financeiro/provedores/pluggy/pluggy.provedor.ts
- Teste: ts/api/src/financeiro/provedores/pluggy/pluggy.spec.ts › "RG-02: /v2/transactions só recebe parâmetros que a Pluggy aceita (sem pageSize)"
- Reincidências: (nenhuma)

## RG-01 — Financeiro: toda recorrência aparecia como "Nova cobrança recorrente"
- Data: 2026-11-28
- Sintoma: na Visão geral do Financeiro, assinaturas e contas que já existiam no histórico (Netflix, aluguel) apareciam como alerta "Nova cobrança recorrente" logo depois da análise.
- Causa: o alerta comparava a data em que a recorrência foi detectada com a data de criação da CONEXÃO; uma conexão antiga (ou recalculada depois) fazia o lote inicial inteiro parecer novo.
- Correção: o marco passou a ser a recorrência mais antiga do titular (o lote da primeira análise); a regra virou função pura `recorrenciasNovasParaAlerta`.
- Arquivos: ts/api/src/financeiro/motor/alertas.ts, ts/api/src/financeiro/financeiro.service.ts
- Teste: ts/api/src/financeiro/motor/motor.spec.ts › "RG-01: só é \"nova\" a recorrência detectada depois do lote inicial"
- Reincidências: (nenhuma)

