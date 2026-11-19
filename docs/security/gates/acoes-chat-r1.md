# Parecer: gate de código — "fechar sem perguntar" e ações de escrita do chat (r1)

Veredito: **REPROVADO**
Data: 2026-11-19
Revisor: Security Engineer Agent

## Escopo
- Dispensa "não perguntar de novo" ao fechar aplicativo: executor, registro/hook das ferramentas, ferramenta desktop, `decidir`, política desktop, controller, schema e migração, cartão de aprovação e Ambiente local.
- Ferramentas novas do orquestrador: `enviar_email`, `responder_email`, `criar_evento_agenda`, `listar_regras`, `criar_regra`, `editar_regra`; serviço `acoes-conectores`; escopos OAuth `gmail.send` e `calendar.events`.

## O que estava correto
- O gateway seguia exigindo `AprovacaoAcao` aprovada da mesma execução/etapa/ferramenta, não vencida, com o mesmo hash e o vínculo `Programa:`; risco "alto" mantido para o agente (`SempreAlto`).
- Pela tela a lista de dispensas só encolhe; falha do revisor = `atencao`; hooks falham fechado.
- MIME sem injeção de cabeçalho; regras do chat nunca usam poder de admin.

## Achados (IDs no registro: `GH-*`)
| ID | Sev. | Título |
|---|---|---|
| GH-01 | ALTA | A dispensa ignorava contaminação (SR-06/06c) e palavra de ativação (SR-06b) |
| GH-02 | ALTA | Contradição com o SR-05 sem requisito registrado; o gateway não distinguia a aprovação sem clique |
| GH-03 | ALTA | `responder_email` não mostrava o destinatário real (Reply-To) na aprovação |
| GH-04 | MEDIA | Gravar a dispensa exigia só `ia.usar` (SR-34) |
| GH-05 | MEDIA | Opção de lembrar com parecer "atenção" e com o nome dado pelo modelo |
| GH-06 | MEDIA | Lembrar resolvia o app de novo pelo nome |
| GH-07 | MEDIA | Envio e convites com permissão de leitura |
| GH-08 | MEDIA | Escopos de escrita obrigatórios em toda conexão |
| GH-09 | MEDIA | Regras pelo chat como canal de injeção persistente |
| GH-10 | BAIXA | Resumo do evento sem descrição e fim |
| GH-11 | BAIXA | Auditoria da dispensa não obrigatória |
| GH-12 | BAIXA | Caracteres bidi/largura zero no texto aprovado |
| GH-13 | INFO | Cabeçalhos longos não dobrados |

## Condições para aprovação
1. GH-01: não dispensar em execução contaminada nem por palavra de ativação fora de comando direto conferido; testes por caso.
2. GH-02: SR-05a em `requisitos.md`, achado e threat-model; aprovação marcada com origem própria; gateway reconfere na transação.
3. GH-03: destino real, remetente e assunto na aprovação, alerta quando Reply-To ≠ From, destino amarrado e conferido na execução, Outlook `replyTo`.
4. Recomendados no mesmo ciclo: GH-04, GH-05, GH-06, GH-11. GH-07/08/09 podem ficar abertos com decisão do dono.

Correções aplicadas: ver `achados.md` (status CORRIGIDO, pendente revalidação — r2).
