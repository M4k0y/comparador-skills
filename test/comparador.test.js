import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {
  parseRepo, parseFrontmatter, parseAllowedTools, skillPaths, scriptsEnSkills,
  analizarSkills, resumirRepo, formatear, MAX_SKILLS_LEIDAS
} from '../src/comparador.js';
import { main } from '../src/cli.js';

const AHORA = Date.parse('2026-12-05T00:00:00Z');

test('parseRepo acepta usuario/repo y URLs, rechaza lo demás', () => {
  assert.equal(parseRepo('a/b').full, 'a/b');
  assert.equal(parseRepo('https://github.com/a-1/b.c.git').full, 'a-1/b.c');
  assert.equal(parseRepo('https://github.com/a/b/').full, 'a/b');
  assert.equal(parseRepo('solo'), null);
  assert.equal(parseRepo('a/b/c'), null);
  assert.equal(parseRepo('../x'), null);
  assert.equal(parseRepo(''), null);
});

test('frontmatter y allowed-tools en sus distintas formas', () => {
  const fm = parseFrontmatter('---\r\nname: "pdf"\r\nallowed-tools: Read, Grep\r\n---\r\n# hola');
  assert.equal(fm.name, 'pdf');
  assert.deepEqual(parseAllowedTools(fm['allowed-tools']), ['Read', 'Grep']);
  assert.deepEqual(parseAllowedTools('Bash(git status:*) Read'), ['Bash(git status:*)', 'Read']);
  assert.deepEqual(parseAllowedTools('[Read, "WebFetch"]'), ['Read', 'WebFetch']);
  const lista = parseFrontmatter('---\nallowed-tools:\n  - Bash(npm test)\n  - Edit\nname: x\n---\n');
  assert.deepEqual(parseAllowedTools(lista['allowed-tools']), ['Bash(npm test)', 'Edit']);
  assert.equal(parseFrontmatter('# sin frontmatter'), null);
  assert.equal(parseFrontmatter('---\nname: x\n(sin cierre)'), null);
  assert.equal(parseAllowedTools(undefined), null);
});

test('skillPaths ignora node_modules, carpetas ocultas y nombres parecidos', () => {
  const tree = [
    { type: 'blob', path: 'skills/pdf/SKILL.md' },
    { type: 'blob', path: 'skills/pdf/scripts/llenar.py' },
    { type: 'blob', path: 'skills/pdf/MY_SKILL.md' },
    { type: 'blob', path: 'skills/pdf/SKILL.md.bak' },
    { type: 'blob', path: 'node_modules/x/SKILL.md' },
    { type: 'blob', path: '.github/SKILL.md' },
    { type: 'blob', path: '.claude/skills/a/SKILL.md' },
    { type: 'tree', path: 'skills/SKILL.md' },
    { type: 'blob', path: 'tools/otro.py' }
  ];
  const paths = skillPaths(tree);
  assert.deepEqual(paths, ['.claude/skills/a/SKILL.md', 'skills/pdf/SKILL.md']);
  assert.equal(scriptsEnSkills(tree, paths), 1, 'el script fuera de una skill no cuenta');
});

test('analizarSkills: herramientas, riesgos, sin restricción y sin frontmatter', () => {
  const tree = ['a', 'b', 'c', 'd'].map((n) => ({ type: 'blob', path: 's/' + n + '/SKILL.md' }));
  const textos = {
    's/a/SKILL.md': '---\nname: a\nallowed-tools: Read, Bash(git log:*)\nlicense: MIT\n---\n',
    's/b/SKILL.md': '---\nname: b\n---\n',
    's/c/SKILL.md': 'sin frontmatter'
  };
  const r = analizarSkills(tree, textos);
  assert.equal(r.total, 4);
  assert.equal(r.leidas, 3);
  assert.equal(r.sinRestriccion, 1);
  assert.equal(r.sinFrontmatter, 1);
  assert.deepEqual(r.herramientas, ['Bash(git log:*)', 'Read']);
  assert.deepEqual(r.riesgos, ['ejecuta comandos']);
  assert.deepEqual(r.licenciasEnSkills, ['MIT']);
});

test('resumirRepo y formatear: repo sin licencia, viejo y sin skills', () => {
  const r = resumirRepo({
    repo: { full_name: 'a/viejo', license: null, pushed_at: '2025-01-01T00:00:00Z', stargazers_count: 3, open_issues_count: 0, archived: true },
    tree: [], truncado: true, textos: {}
  }, AHORA);
  assert.equal(r.meses, 23);
  for (const a of ['sin licencia en el repo', 'archivado', 'no tiene SKILL.md', 'árbol muy grande: GitHub no lo devolvió entero']) {
    assert.ok(r.avisos.includes(a), a);
  }
  assert.ok(r.avisos.some((a) => a.startsWith('sin cambios desde hace 23')));
  const otro = resumirRepo({ repo: { full_name: 'b/nuevo', license: { spdx_id: 'NOASSERTION' }, pushed_at: '2026-12-01T00:00:00Z', stargazers_count: 1, open_issues_count: 2 }, tree: [], textos: {} }, AHORA);
  assert.equal(otro.licencia, 'otra');
  const txt = formatear([r, otro]);
  assert.match(txt, /Licencia\s+—\s+otra/);
  assert.match(txt, /\(este mes\)/);
  assert.match(txt, /no es una auditoría/);
});

// Servidor que imita api.github.com y raw.githubusercontent.com.
function servidor(rutas) {
  const s = http.createServer((req, res) => {
    const h = rutas[req.url];
    if (!h) { res.writeHead(404); return res.end('{}'); }
    const [codigo, cuerpo, cabeceras = {}] = typeof h === 'function' ? h(req) : h;
    res.writeHead(codigo, { 'content-type': 'application/json', ...cabeceras });
    res.end(typeof cuerpo === 'string' ? cuerpo : JSON.stringify(cuerpo));
  });
  return new Promise((ok) => s.listen(0, '127.0.0.1', () => ok(s)));
}

test('CLI de punta a punta contra un servidor local', async () => {
  const repo = (n, extra = {}) => ({ full_name: 'u/' + n, default_branch: 'main', license: { spdx_id: 'MIT' }, pushed_at: '2026-11-20T00:00:00Z', stargazers_count: 5, open_issues_count: 1, ...extra });
  const muchas = Array.from({ length: MAX_SKILLS_LEIDAS + 5 }, (_, i) => ({ type: 'blob', path: 'sk/' + i + '/SKILL.md' }));
  let auth = null;
  const rutas = {
    '/repos/u/uno': (req) => { auth = req.headers.authorization; return [200, repo('uno')]; },
    '/repos/u/uno/git/trees/main?recursive=1': [200, { tree: [{ type: 'blob', path: 'x/SKILL.md' }, { type: 'blob', path: 'x/run.sh' }] }],
    '/raw/u/uno/main/x/SKILL.md': [200, '---\nname: x\nallowed-tools: WebFetch\n---\n'],
    '/repos/u/dos': [200, repo('dos', { default_branch: 'dev/2' })],
    '/repos/u/dos/git/trees/dev%2F2?recursive=1': [200, { tree: muchas }]
  };
  for (const t of muchas) rutas['/raw/u/dos/dev%2F2/' + t.path] = [200, '---\nname: n\n---\n'];
  const s = await servidor(rutas);
  const base = 'http://127.0.0.1:' + s.address().port;
  try {
    const opciones = { api: base, raw: base + '/raw' };
    const r = await main(['u/uno', 'https://github.com/u/dos', '--json'], { env: { GITHUB_TOKEN: 'falso' }, opciones });
    assert.equal(r.codigo, 0, r.error);
    assert.equal(auth, 'Bearer falso');
    const [uno, dos] = JSON.parse(r.salida);
    assert.deepEqual(uno.skills.riesgos, ['usa la red']);
    assert.equal(uno.skills.scripts, 1);
    assert.equal(dos.skills.total, MAX_SKILLS_LEIDAS + 5);
    assert.equal(dos.skills.leidas, MAX_SKILLS_LEIDAS);
    assert.ok(dos.avisos.includes('leídas 30 de 35 skills'));
    const texto = await main(['u/uno', 'u/dos'], { env: {}, opciones });
    assert.match(texto.salida, /Acceso extra\s+usa la red/);
    assert.ok(!texto.salida.includes('falso'), 'el token nunca se imprime');
  } finally { s.close(); }
});

test('errores: uso, repo inexistente, límite de API y sin conexión', async () => {
  assert.equal((await main(['a/b'])).codigo, 2);
  assert.equal((await main(['a/b', 'c/d', 'e/f', 'g/h', 'i/j'])).codigo, 2);
  assert.match((await main(['a/b', 'nada'])).error, /no parece un repo/);
  assert.match((await main(['a/b', 'A/B'])).error, /repetido/);
  assert.match((await main(['a/b', 'c/d', '--raro'])).error, /Opción desconocida/);
  assert.equal((await main(['-h'])).codigo, 0);

  const s = await servidor({
    '/repos/u/limite': [403, { message: 'rate limit' }, { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': '1796463947' }],
    '/repos/u/roto': [500, 'x']
  });
  const base = 'http://127.0.0.1:' + s.address().port;
  const opciones = { api: base, raw: base };
  try {
    assert.match((await main(['u/noexiste', 'u/limite'], { env: {}, opciones })).error, /u\/noexiste: no existe o es privado/);
    const lim = await main(['u/limite', 'u/x'], { env: {}, opciones });
    assert.equal(lim.codigo, 1);
    assert.match(lim.error, /Límite de la API.*GITHUB_TOKEN/);
    assert.match((await main(['u/roto', 'u/x'], { env: {}, opciones })).error, /respondió 500/);
  } finally { s.close(); }
  const sinRed = await main(['u/a', 'u/b'], { env: {}, opciones: { fetchFn: () => Promise.reject(new Error('ECONNREFUSED')) } });
  assert.match(sinRed.error, /No hay conexión/);
});
