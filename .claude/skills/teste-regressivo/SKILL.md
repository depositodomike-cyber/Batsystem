---
name: teste-regressivo
description: Teste regressivo obrigatório do Batsystem/Oracle. Use ao terminar QUALQUER mudança de código (feature, correção, refactor) antes de dizer que está pronto, e ANTES de começar a corrigir um bug, para checar se ele já foi corrigido antes. Roda as suítes das áreas tocadas (api, demo, desktop, desktop-agent), consulta o registro de bugs em docs/regressoes.md e exige teste de regressão para cada bug corrigido.
---

# Teste regressivo

Objetivo: não refazer o que já funciona e não reintroduzir um bug que já foi corrigido.
Vale para toda mudança de código neste repositório, inclusive as pequenas.

## 1. Antes de mexer (sempre que for corrigir um bug ou mexer em área sensível)

1. Procure o sintoma e os arquivos em `docs/regressoes.md`. Se o bug já está lá, é **reincidência**:
   - leia a causa e a correção anteriores e veja por que o teste existente não pegou;
   - corrija na raiz, não com outro remendo por cima;
   - acrescente a data em `- Reincidências:` da entrada existente (não crie entrada nova).
2. Procure no histórico se isso já foi feito ou desfeito antes:
   `git log --oneline -S "<trecho ou nome>"` e `git log --oneline -- <arquivo>`.
   Se a mudança pedida desfaz uma decisão recente (commit com "volta a", "de novo", revert),
   diga isso ao usuário antes de refazer.
3. Antes de escrever código novo, procure se já existe função/componente equivalente (Grep pelo nome
   e pelo comportamento). Reaproveite em vez de duplicar.

## 2. Bug corrigido = teste que falha sem a correção

Para toda correção de bug:
1. Escreva (ou ajuste) um teste que reproduz o bug. Confirme que ele **falha sem a correção**
   (rode antes de corrigir, ou desfaça a correção temporariamente) e passa com ela.
2. Onde fica o teste:
   - API: `ts/api/src/**/<arquivo>.spec.ts` (jest).
   - Front: `ts/demo/src/**/<arquivo>.test.ts` (node --test). **Arquivo novo precisa entrar na
     lista do script `test:unit` em `ts/demo/package.json`**, senão não roda.
   - Desktop: `desktop/test/<area>.test.ts`.
   - Agente .NET: `desktop-agent/tests/OracleAgent.Tests`.
3. Registre em `docs/regressoes.md` usando o modelo do arquivo (próximo número `RG-xx`),
   com `- Arquivos:` e `- Teste:` preenchidos. O script usa essas linhas para avisar futuras mudanças.

Se o bug não puder ser coberto por teste automatizado (visual, só no Oracle Desktop, depende de
serviço externo), registre mesmo assim, com `- Teste: manual — <passo a passo para verificar>`.

## 3. Rodar a regressão antes de concluir

Da raiz do repositório:

```
node scripts/regressao.mjs
```

- Roda só as suítes das áreas que mudaram (`--tudo` roda todas; `--base main` compara com a main;
  `--rapido` pula o typecheck do front, que leva ~45s).
- Avisa quando a mudança toca arquivo com bug registrado e quando há código alterado sem teste.
- Mudanças em `ts/demo` que afetam o app desktop também precisam ser checadas no Oracle Desktop
  (ver memória "Foco no app desktop").

Se alguma suíte falhar:
- falha em teste que você não tocou = **regressão**: corrija o código, não o teste;
- só altere um teste existente se o comportamento mudou de propósito, e diga isso ao usuário;
- nunca use `.skip`, `--passWithNoTests` ou apague teste para ficar verde.

## 4. Relatório ao usuário

Ao concluir, diga em uma ou duas linhas:
- quais suítes rodaram e o resultado (ex.: "API 800/800, front 19/19");
- o teste de regressão criado (arquivo › nome) e a entrada `RG-xx`, se foi correção de bug;
- o que **não** foi verificado (ex.: "não testei no Oracle Desktop", "agente .NET não rodado").
