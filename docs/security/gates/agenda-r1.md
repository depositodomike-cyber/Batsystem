# Gate de código — Agenda (tela estilo Google Agenda + escritas pelo Assistente), rodada 1

Data: 2026-11-24 · Revisor: agente `security-engineer` · Veredito: **APROVADO com ressalvas** (sem CRITICA/ALTA).

## Escopo
- Ferramentas do Assistente: `editar_evento_agenda`, `excluir_evento_agenda`, `responder_convite_agenda`, `criar_agenda`; `criar_evento_agenda` com `calendarioId`/`comMeet`; `ler_agenda` passa a expor id, calendarioId e "pode editar".
- `acoes-conectores.service.ts` (PATCH/DELETE com If-Match, RSVP só do attendee `self`, agendas só se criadas pelo Oracle), `agenda-api.service.ts`, `agenda-capacidades.ts`, `agenda.controller.ts` (rotas REST da tela), `dto/agenda.dto.ts`.
- Escopos OAuth novos: `calendar.app.created`, `calendar.calendarlist`. Modelo `AgendaCriada`.

## Conferido
1. Troca de eventoId/calendarioId entre aprovação e execução: impossível (hash da entrada no executor; executa com a entrada gravada).
2. Versão (etag) do resumo não é forjável por conteúdo do evento: é o último trecho, regex ancorada no fim, sem `m`; sem etag, recusa.
3. Isolamento por empresa e usuário em todas as rotas e na tabela `AgendaCriada`.
4. Nenhuma escrita do Assistente sem aprovação humana (`escrita_externa`; falha no `avaliar` nega).

## Achados e tratamento
Ver `docs/security/achados.md`, GH-17 a GH-24. Corrigidos nesta rodada: GH-17 (ids `.`/`..` em URL), GH-18 (texto de terceiros no cartão), GH-19 (+N convidados), GH-20 (escopos desconhecidos não presumem os pedidos), GH-23 (`primary` não casava com a lista). Pendente revalidação.
