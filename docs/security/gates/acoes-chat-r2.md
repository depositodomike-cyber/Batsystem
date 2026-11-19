# Parecer: gate de código — dispensa de fechar e ações de escrita do chat (r2)

Veredito: **APROVADO**
Data: 2026-11-19
Revisor: Security Engineer Agent (revalidação do r1, `acoes-chat-r1.md`)

## Evidências
- `npx jest src/orquestrador src/desktop src/conectores src/memorias`: 465 passaram; a única falha era `liberacao.spec.ts`, que depende destes status irem para VALIDADO (GH-16).
- Testes novos: `gateway.service.spec` bloco "SR-05a" (dispensado passa; sem dispensa, contaminada, voz fora de comando direto e outra operação negam; voz com comando direto passa); `orquestrador.service.spec` "não perguntar de novo" (permissão, parecer, negar, falha de auditoria); `executor.service.spec` "aprovação lembrada"; `acoes.spec` (GH-03).
- GH-01/02: `dispensaPermitida` (execução limpa no banco; voz só com `verificarComandoDireto`); aprovação `lembrada: true` sem `decididoPorId`; gateway reconfere na transação depois das checagens do SR-07, que seguem iguais. Agente continua exigindo risco alto.
- GH-03: destino real lido antes da aprovação (Reply-To/From; Outlook `replyTo`), mostrado com alerta, e conferido na execução. Tentativas de forjar "Vai para:" só causaram recusa, nunca desvio.
- GH-04/05/06/10/11: verificados (desktop.configurar, parecer `seguir`, auditoria obrigatória, programa resolvido no resumo, resumo do evento completo).

## Requisitos
SR-05/05a, SR-06/06c, SR-06b/06d, SR-07, SR-30, SR-34: atendidos. "Resumo mostra tudo que sai": atendido, resta GH-12.

## Achados novos
| ID | Sev. | Título | Correção |
|---|---|---|---|
| GH-14 | BAIXA | Destino da resposta extraído do texto do resumo por regex | Guardar o destino em campo estruturado da aprovação |
| GH-15 | BAIXA | Voz: 2º comando direto em < 3 s passa no executor e é negado no gateway com erro (fail-closed) | Aplicar o limite de 3 s em `dispensaPermitida` para cair na aprovação normal |
| GH-16 | INFO | `liberacao.spec` falha enquanto GH-01..03 estão CORRIGIDO | Passa com VALIDADO |

## Condições (não bloqueiam)
GH-07, GH-08 e GH-09 exigem decisão ou aceite formal do dono em `achados.md` antes de liberar para outros usuários.
