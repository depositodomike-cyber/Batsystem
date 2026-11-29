#!/usr/bin/env node
// Teste regressivo do Batsystem/Oracle.
//
// Descobre o que mudou (working tree + arquivos novos, ou desde uma base),
// roda as suítes das áreas tocadas e avisa quando a mudança passa por um
// arquivo que já teve bug registrado em docs/regressoes.md.
//
// Uso:
//   node scripts/regressao.mjs              # áreas tocadas desde o último commit
//   node scripts/regressao.mjs --base main  # áreas tocadas desde a main
//   node scripts/regressao.mjs --tudo       # todas as suítes
//   node scripts/regressao.mjs --rapido     # pula typecheck do front (45s+)

import { execSync, spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const tudo = args.includes('--tudo');
const rapido = args.includes('--rapido');
const baseIdx = args.indexOf('--base');
const base = baseIdx >= 0 ? args[baseIdx + 1] : null;

const SUITES = [
  { area: 'api', prefixo: 'ts/api/', nome: 'API (jest)', cwd: 'ts/api', cmd: 'npx jest --silent' },
  { area: 'demo', prefixo: 'ts/demo/', nome: 'Front (node --test)', cwd: 'ts/demo', cmd: 'npm run test:unit --silent' },
  { area: 'demo', prefixo: 'ts/demo/', nome: 'Front (typecheck)', cwd: 'ts/demo', cmd: 'npx tsc -b', lento: true },
  { area: 'desktop', prefixo: 'desktop/', nome: 'Desktop (node --test)', cwd: 'desktop', cmd: 'npm test --silent' },
  { area: 'agente', prefixo: 'desktop-agent/', nome: 'Agente .NET (dotnet test)', cwd: 'desktop-agent', cmd: 'dotnet test --nologo -v q' },
];

function git(cmd) {
  try {
    return execSync(`git ${cmd}`, { cwd: RAIZ, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
      .split('\n').map((s) => s.trim()).filter(Boolean);
  } catch {
    return [];
  }
}

function arquivosAlterados() {
  const lista = base
    ? [...git(`diff --name-only ${base}...HEAD`), ...git('diff --name-only HEAD')]
    : git('diff --name-only HEAD');
  lista.push(...git('ls-files --others --exclude-standard'));
  return [...new Set(lista.map((f) => f.replace(/\\/g, '/')))]
    .filter((f) => !f.startsWith('.claude/worktrees/'));
}

// Lê docs/regressoes.md: cada bug é um "## RG-xx" com uma linha "- Arquivos: a, b".
function bugsRegistrados() {
  const caminho = join(RAIZ, 'docs', 'regressoes.md');
  if (!existsSync(caminho)) return [];
  const blocos = readFileSync(caminho, 'utf8').split(/^## /m).slice(1);
  return blocos.map((b) => {
    const titulo = b.split('\n')[0].trim();
    const linha = b.match(/^-\s*\*{0,2}Arquivos\*{0,2}:\s*(.+)$/im);
    const teste = b.match(/^-\s*\*{0,2}Teste\*{0,2}:\s*(.+)$/im);
    const arquivos = linha
      ? linha[1].split(',').map((s) => s.replace(/`/g, '').trim()).filter(Boolean)
      : [];
    return { titulo, arquivos, teste: teste ? teste[1].trim() : null };
  }).filter((b) => /^RG-\d+/.test(b.titulo) && !/^RG-0+\b/.test(b.titulo) && b.arquivos.length);
}

const alterados = arquivosAlterados();
const areas = new Set(
  tudo ? SUITES.map((s) => s.area) : SUITES.filter((s) => alterados.some((f) => f.startsWith(s.prefixo))).map((s) => s.area),
);

console.log(`\n== Teste regressivo ${tudo ? '(todas as suítes)' : base ? `(desde ${base})` : '(mudanças locais)'}`);
console.log(`Arquivos alterados: ${alterados.length}`);

// 1. Bugs já vistos nos arquivos tocados
const tocados = bugsRegistrados().filter((b) =>
  b.arquivos.some((a) => alterados.some((f) => f === a || f.startsWith(a.endsWith('/') ? a : `${a}/`) || f === a)),
);
if (tocados.length) {
  console.log('\n!! Esta mudança passa por código que já teve bug registrado:');
  for (const b of tocados) {
    console.log(`   - ${b.titulo}${b.teste ? `  (teste: ${b.teste})` : '  (SEM teste de regressão!)'}`);
  }
  console.log('   Releia o registro em docs/regressoes.md antes de concluir.');
}

// 2. Código alterado sem teste alterado
const codigo = alterados.filter((f) => /\.(ts|tsx|cs)$/.test(f) && !/\.(spec|test)\.tsx?$|Tests?\//.test(f));
const testes = alterados.filter((f) => /\.(spec|test)\.tsx?$|Tests?\//.test(f));
if (codigo.length && !testes.length) {
  console.log(`\n!  ${codigo.length} arquivo(s) de código alterado(s) e nenhum teste novo/alterado.`);
  console.log('   Se foi correção de bug, falta o teste que impede a volta dele.');
}

// 3. Suítes
if (!areas.size) {
  console.log('\nNenhuma área com suíte foi tocada. Nada para rodar.');
  process.exit(0);
}

const resultados = [];
for (const s of SUITES) {
  if (!areas.has(s.area)) continue;
  if (s.lento && rapido) { resultados.push({ ...s, status: 'pulado' }); continue; }
  if (!existsSync(join(RAIZ, s.cwd))) continue;
  console.log(`\n-- ${s.nome}: ${s.cmd}`);
  const ini = Date.now();
  const r = spawnSync(s.cmd, { cwd: join(RAIZ, s.cwd), shell: true, stdio: 'inherit' });
  resultados.push({ ...s, status: r.status === 0 ? 'ok' : 'FALHOU', seg: ((Date.now() - ini) / 1000).toFixed(0) });
}

console.log('\n== Resumo');
for (const r of resultados) console.log(`   ${r.status.padEnd(7)} ${r.nome}${r.seg ? ` (${r.seg}s)` : ''}`);
const falhou = resultados.some((r) => r.status === 'FALHOU');
console.log(falhou ? '\nREGRESSÃO: há suíte falhando. Não conclua a tarefa assim.\n' : '\nSem regressão nas suítes rodadas.\n');
process.exit(falhou ? 1 : 0);
