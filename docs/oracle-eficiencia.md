# Oracle: eficiência de agentes e tokens

Este documento cobre o que foi auditado, o que mudou em cada fase, quanto isso
economiza (medido) e o que continua limitado. O código é todo da API (`ts/api`).
A exceção é o corte do histórico no cliente (`ts/demo`).

O princípio foi este: **fazer o mesmo trabalho com menos processamento
desnecessário**, estendendo o que já existe (Alfred, orquestrador, registro de
ferramentas, Memory/Repositório, log de decisões) e sem criar sistemas paralelos.

## 1. Auditoria: estado encontrado e o que foi feito

| Requisito | Antes | Agora | Onde |
|---|---|---|---|
| Roteamento central de modelos | ✅ Alfred em toda geração de texto | ✅ sem mudança na seleção | `ai/ai.service.ts` (`comFailover` → `alfred.planejar`) |
| Alfred conhece o contexto real | 🟡 ignorava as definições de ferramentas | ✅ soma definições e entradas das chamadas | `alfred/analisador.ts` (`tokensFerramentas`) |
| Tokens de cache e raciocínio | ❌ o cache era somado à entrada; o raciocínio era ignorado | ✅ separados quando o provedor informa | `ai/uso-llm.ts` |
| Preço de cache | ❌ o cache era cobrado como entrada normal | ✅ Anthropic com 0,1× na leitura e 1,25× na gravação; OpenAI sem preço conferido (cobra como entrada, de forma conservadora) | `alfred/catalogo-modelos.ts` |
| Custo por execução, agente e etapa | 🟡 só os turnos do executor tinham `execucaoId`; o revisor era descartado | ✅ toda chamada feita dentro da execução é atribuída (AsyncLocalStorage) | `ai/contexto-execucao.ts` |
| Latência, falhas e tentativas | 🟡 tentativas sim; latência não | ✅ latência por chamada no log de decisões | `decisoes_modelo_ia.latenciaMs` |
| Indicadores e diagnóstico | ❌ só soma de tokens por usuário | ✅ `GET /uso/eficiencia`, `GET /uso/execucoes/:id/custos`, diagnóstico na auditoria | `uso/uso-eficiencia.service.ts`, `orquestrador/diagnostico.ts` |
| Prompt caching | 🟡 só o system da Anthropic | ✅ também ferramentas e conversa (Anthropic); `prompt_cache_key` (OpenAI); system do executor fixo | `ai/providers.ts`, `orquestrador/prompts.ts` |
| Histórico | ❌ todo o histórico ia em todo turno; 400 a partir do 13º turno | ✅ cliente manda 12 turnos; os 4 recentes inteiros e os antigos resumidos | `assistente/Provider.tsx`, `orquestrador.service.ts` |
| Compactação | ❌ nenhuma | ✅ recuperável (`reler_resultado`), com limiar adaptativo ao cache | `orquestrador/compactacao.ts` |
| Recuperação progressiva | 🟡 `buscar_memoria` com k fixo | ✅ `profundidade: "ampla"` e `pagina` | `ai/prompt.service.ts` (`recuperarMemoria`) |
| Ferramentas progressivas | ❌ todas as definições em todo turno | 🟡 implementado, **desligado por padrão** (ver §3.4) | `orquestrador/ferramentas-progressivas.ts` |
| Cache de resultados | ❌ nenhum | ✅ por execução e por prazo, isolado por usuário e escopo | `orquestrador/ferramentas/cache-resultados.service.ts` |
| Repetição e ciclos | 🟡 só os orçamentos fixos | ✅ falha não se repete igual; notas de repetição e de falta de progresso | `orquestrador/progresso.ts` |
| Orçamento adaptativo | ❌ limites rígidos | ✅ +50% (até 2×) quando há progresso; estimativa inicial na auditoria | `orquestrador/progresso.ts`, `execucao.estimada` |
| Paralelismo | ✅ `emParalelo`, concorrência 3 | ✅ sem mudança | `executor.service.ts` |
| Ciclos entre agentes | ✅ agentes não têm ferramentas (delegação de um nível só) | ✅ sem mudança | `ferramentas/leitura.ts` |
| Estado estruturado da execução | ✅ `execucoes.estado` com checkpoint por turno | ✅ ganhou originais compactados, repetições, falhas e extensões | `executor.service.ts` (`EstadoExecutor`) |

Nada foi reconstruído. Alfred, Alfred Free (sem fallback pago), modo manual,
agentes, Memory, Repositório, autenticação e permissões seguem como estavam.
A suíte que já existia continua verde: 53 suítes, 736 testes.

## 2. Fases

### Fase 1: medição

- **Consumo por provedor** (`ai/uso-llm.ts`). `entrada` continua sendo o total, para não mudar o significado do campo. `cacheLeitura`, `cacheEscrita` e `raciocinio` só aparecem quando o provedor os informa: ausente quer dizer "não informado", nunca zero.
- **Contexto da execução** (`ai/contexto-execucao.ts`). Revisor, agentes (`consultar_agente`), busca web e geradores herdam a execução, a etapa e o agente sem que nenhuma assinatura mude. Cada chamada é registrada **uma vez**, na origem, e os totais são a soma desses registros, sem contagem dupla.
- **Migração aditiva** `20261124120000_eficiencia_tokens`:
  - `decisoes_modelo_ia`: cache, raciocínio, latência, etapa, agente, agente pai, chamadas de ferramenta;
  - `execucoes`: chamadas de IA, cache lido, custo estimado;
  - `etapas_execucao.reaproveitada`.
- **Diagnóstico de desperdício** em `execucao.concluida`: contexto grande, chamadas repetidas, resultados truncados, cache pouco aproveitado (só quando o provedor informou o cache) e limite atingido.

### Fase 2: prompt caching

- **Anthropic.** Breakpoint na última ferramenta, no system e no último bloco da conversa (3 dos 4 permitidos). Cada turno relê do cache o turno anterior inteiro.
- **System do executor fixo.** O plano agora vai como `<plano>` na primeira mensagem, então o system + diretrizes viram um prefixo compartilhado entre execuções.
- **Chat de squad.** Os títulos do vault (dinâmicos) passaram para depois das diretrizes.
- **OpenAI.** `prompt_cache_key` com o hash do system (nenhum texto legível). O OpenRouter não recebe o campo, porque não o documenta.

### Fase 3: contexto e compactação

- **Histórico.** 12 turnos no máximo, enviados pelo cliente. Isso corrige o 400 do `/ai/orquestrar`. Os 4 turnos mais recentes vão inteiros; os anteriores levam a pergunta inteira e a resposta resumida em 800 caracteres. É determinístico e não gasta nenhuma chamada de IA.
- **Compactação recuperável.**
  - Quando o histórico do loop passa do limiar, os resultados antigos viram uma prévia com a etapa (`t2.1`), e o original vai para o estado, fora do prompt.
  - `reler_resultado` devolve o original.
  - Objetivo, decisões (texto do modelo), chamadas, fontes e os dois turnos mais recentes não mudam.
- **Limiar adaptativo.** 60k tokens sem cache do provedor e 100k com o cache ativo. Medido: compactar a 60k com o cache funcionando **custava mais**, porque invalida o cache (§3.3).
- **`buscar_memoria`.** Ganhou `profundidade: "ampla"` (12 notas, trechos de 1500 caracteres, 14k no total) e `pagina`, sobre a mesma busca do Assistente. O caminho padrão é idêntico ao de antes.

### Fase 4: ferramentas progressivas (atrás de flag)

- **Catálogo.** O registro ganhou `categoria` e `nivel`. A categoria vem da ferramenta ou do arquivo que a fornece; continua havendo um catálogo só.
- **Conjunto oferecido.** Com `ORQUESTRADOR_FERRAMENTAS_PROGRESSIVAS=true`, o executor oferece as essenciais, as do plano, as já usadas e `carregar_ferramentas`, que abre outras categorias.
- **Segurança.** Permissão e política não mudam: a lista parte do que o usuário pode usar, e cada chamada é conferida. Retomadas e comandos diretos levam o conjunto completo.

### Fase 5: cache de resultados

- **Mesma execução.** Uma chamada idêntica reaproveita o resultado, que vai marcado com a etapa de origem e a idade. A etapa fica com `reaproveitada = true` e o evento `ferramenta.reaproveitada` na auditoria.
- **Entre execuções.** Só leituras com prazo declarado:

  | Ferramenta | Prazo |
  |---|---|
  | memória | 2 min |
  | web | 15 min |
  | página | 30 min |
  | e-mail e agenda | 60 s |
  | Drive | 2 a 5 min |
  | lista de agentes | 5 min |

- **O que nunca entra.** Erros, escritas e ferramentas do computador.
- **Invalidação.** Qualquer escrita bem-sucedida do usuário limpa o cache dele entre execuções.
- **Isolamento.** A chave leva empresa, usuário, organização e repositório. É só memória do processo, nunca persistida, e não é Memory.

### Fase 6: delegação, repetição e orçamento

- **Falhas.** Uma chamada que falhou não roda de novo igual na mesma execução; o modelo recebe o motivo.
- **Notas para o modelo.** A partir da 3ª chamada idêntica, ou num turno sem nada novo, o resultado leva uma nota para reavaliar o plano. Nada é interrompido.
- **Limites.** Ganham +50% (até 2 vezes) quando os dois últimos turnos trouxeram progresso (fonte nova ou chamada inédita). Sem progresso, a execução para como antes. O teto de custo do Alfred continua valendo.
- **Estimativa.** No planejamento, a auditoria `execucao.estimada` registra as chamadas previstas e o custo provável, calculado pelo custo médio das chamadas do executor do próprio usuário. O endpoint de custos mostra previsto × real.
- **Prompt do executor.** Delegar só quando a especialidade agrega; usar a resposta do especialista diretamente, sem re-resumir.

### Fase 7: Alfred

- **Tamanho do contexto.** A análise da tarefa passou a somar as definições de ferramentas e as entradas das chamadas. A checagem de janela e o degrau "contexto muito longo" agora valem também para quem usa ferramentas.
- **Seleção.** Nenhuma seleção paralela foi criada; o Alfred continua escolhendo o modelo.

## 3. Medição (antes × depois)

O benchmark está em `ts/api/src/orquestrador/eficiencia.bench.spec.ts` e os números em `docs/eficiencia/*.json`.

Ele roda o **executor real, o AiService real e o registro de ferramentas real**
(as definições são as de verdade). Trocam só as pontas:

- o SDK da Anthropic vira um modelo roteirizado que captura os requests;
- as ferramentas devolvem resultados de tamanho controlado.

Sobre os requests capturados, ele simula o prompt caching da Anthropic: prefixo exato
até o breakpoint, mínimo de 1024 tokens, preço do Claude Sonnet 5 (US$2 / 0,20 /
2,50 / 10 por MTok).

```powershell
cd ts/api; $env:BENCH_SAIDA="../../docs/eficiencia/x.json"; npx jest src/orquestrador/eficiencia.bench.spec.ts
```

As variáveis `BENCH_PROGRESSIVAS=1`, `BENCH_SEM_COMPACTACAO=1` e `BENCH_SEM_CACHE_RESULTADOS=1` ligam ou desligam cada mecanismo.

### 3.1 Resultado final (padrão de produção: progressivas desligadas)

| Cenário | Antes (US$) | Depois (US$) | Δ custo | Execuções de ferramenta |
|---|---|---|---|---|
| execução longa (8 turnos, histórico de 6 turnos) | 0,1997 | 0,0780 | **−61%** | 7 → 7 |
| conversa continuada (histórico longo) | 0,0283 | 0,0219 | **−23%** | 1 → 1 |
| repetição (mesma busca 2×) | 0,0177 | 0,0180 | +2% | **2 → 1** |
| investigação paralela (3 ferramentas, 2 turnos) | 0,0220 | 0,0251 | +14% | 3 → 3 |
| investigação profunda (12 leituras de 20k)\* | — | 0,2626 | — | 12 |

\* Cenário criado na fase 3, sem número "antes" equivalente.

### 3.2 Com as ferramentas progressivas ligadas

| Cenário | Padrão (US$) | Progressivas (US$) | Δ |
|---|---|---|---|
| investigação paralela | 0,0251 | 0,0185 | −26% |
| execução longa | 0,0780 | 0,0680 | −13% |
| repetição | 0,0180 | 0,0105 | −41% |
| conversa continuada | 0,0219 | 0,0150 | −32% |
| investigação profunda | 0,2626 | 0,2500 | −5% |
| plano incompleto (precisa de `carregar_ferramentas`) | 0,0148 | 0,0134 | −9%, **+1 turno** |

### 3.3 Leitura honesta dos números

- **O ganho grande é o cache das execuções longas** (fase 2): de cada turno em diante, a conversa anterior sai a 0,1×.
- **Execuções curtas (2 chamadas) ficaram até 14% mais caras.** O breakpoint da conversa grava cache (1,25×) no último turno, e esse cache não é relido. Não dá para saber antes se um turno é o último. Em compensação, o system + ferramentas passa a ser compartilhado **entre** execuções dentro de 5 minutos, e o benchmark não captura isso, porque cada cenário começa com o cache vazio.
- **Compactação × cache.** Na investigação profunda, compactar a 60k reduzia os tokens enviados em 9%, mas subia o custo de US$0,262 para US$0,286, porque invalidava o cache. Por isso o limiar é adaptativo: com o cache ativo, a compactação fica para quando o tamanho pesa por si (janela e latência). Sem cache (OpenRouter grátis, modelos sem preço de cache), compacta cedo.
- **O cache de resultados** economiza a chamada à ferramenta, não tokens do loop. Em `buscar_web` e `consultar_agente`, isso é uma **chamada de modelo inteira** a menos (a busca e o agente são chamadas de IA), e o benchmark não mede essa parte, porque simula as ferramentas.
- **Qualidade.** O modelo do benchmark é roteirizado. "Resposta correta" aqui quer dizer que a execução chega à mesma resposta final com os mesmos dados. Qualidade real precisa de avaliação com modelo de verdade (§5).

### 3.4 Por que as ferramentas progressivas estão desligadas

O benchmark mostra economia de 5 a 41%, inclusive quando o plano esquece uma
ferramenta. O risco que ele **não** mede é um modelo real responder sem carregar
a categoria de que precisava, por exemplo responder só com a memória quando
devia pesquisar na web. Isso fere o princípio de não fazer menos. A recomendação
é ligar `ORQUESTRADOR_FERRAMENTAS_PROGRESSIVAS=true` num período de teste e
comparar, em `/uso/eficiencia`, o custo por tarefa concluída e a taxa de sucesso.

## 4. Como ler os endpoints

Os dois exigem login e mostram só os dados do próprio usuário.

### `GET /uso/eficiencia?periodo=24h|7d|30d`

Indicadores do período (o log guarda 30 dias):

- **Custo por tarefa:** `execucoes.custoMedioPorConcluidaUsd` é o indicador principal (custo para concluir uma tarefa). Também traz tokens médios, chamadas de IA médias, duração média e taxa de sucesso.
- **Cache:** `taxaCache` = cache lido / entrada, só nas chamadas que informaram; e `economiaCacheUsd`.
- **Ferramentas:** chamadas, reaproveitadas, repetidas, `percentualRepetidas`, delegações por execução e custo das delegações.
- **Composição:** `porFonte`, `porAgente`, `porModelo`, cada um com chamadas, falhas, tokens (normais, cache, raciocínio), custo e latência média.

### `GET /uso/execucoes/:id/custos`

Composição de uma execução:

- **Recortes:** `total`, `porFonte` (executor, planejador, revisor, agente, web…), `porAgente`, `porEtapa`, `porModelo`;
- **Ferramentas:** chamadas, falhas, reaproveitadas, repetidas, delegações;
- **Controle:** `orcamentoLoop` (os tokens que o executor contabiliza para os limites), `duracaoMs`, `diagnostico`, `extensoesDeLimite`, `estimativa` (previsto).

`origemCusto` é sempre `"estimado"`: nenhum provedor usado hoje devolve o custo
real da chamada, e o sistema não inventa esse número.

## 5. Limitações conhecidas

- **Custo real × estimado.** O custo vem do catálogo local, com fonte e data. O preço de cache da OpenAI não foi conferido na fonte; esses tokens são cobrados como entrada normal (estimativa conservadora).
- **Decisão de rota.** A decisão direta × plano acontece antes de a execução existir. Ela aparece como fonte `orquestrador-rota`, fora da composição da execução.
- **Rota direta (`/ai/prompt`).** Não é uma execução: suas chamadas aparecem em `/uso/eficiencia` por fonte, sem execução associada.
- **Escopo do cache de resultados.** É por processo: com mais de uma instância da API, cada uma tem o seu. Não há Redis no projeto, e nenhuma dependência foi adicionada.
- **MCP.** Não existe cliente MCP no Oracle (os conectores são ferramentas fixas). Não havia definições MCP para enxugar.
- **Mídia fora do Alfred.** Transcrição (Whisper), imagem e vídeo (HeyGen) chamam o provedor direto e não entram no log de decisões. Isso já era assim e não mudou.
- **Validação com modelo real.** Os testes e o benchmark usam provedores simulados. A verificação com chamadas reais (custos no endpoint, cache > 0 a partir do 2º turno com a Anthropic) depende de uma execução no ambiente com uma chave de IA.
- **Diretrizes.** Continuam indo inteiras em toda chamada (até 24k caracteres). São política do tenant, então não foram cortadas; com o system estável, elas entram no prefixo em cache.
