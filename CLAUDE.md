# Batsystem / Oracle — regras de desenvolvimento

## Teste regressivo (obrigatório)

Toda mudança de código segue a skill `teste-regressivo` (`.claude/skills/teste-regressivo/SKILL.md`):

- **Antes de corrigir um bug**, procure-o em `docs/regressoes.md` e no `git log`. Se já foi corrigido antes, é reincidência: ache por que voltou e corrija na raiz.
- **Todo bug corrigido ganha um teste** que falha sem a correção, e uma entrada `RG-xx` em `docs/regressoes.md`.
- **Antes de dizer que terminou**, rode `node scripts/regressao.mjs` na raiz e informe o resultado. Suíte vermelha não é entrega.
- Não apague, pule (`.skip`) nem afrouxe teste para ficar verde.
