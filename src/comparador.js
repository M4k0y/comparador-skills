// Lógica pura: no usa red ni disco. Recibe datos ya descargados y devuelve la comparación.

export const MAX_SKILLS_LEIDAS = 30;

// Herramientas que dan a una skill acceso a algo más que leer.
const RIESGO = {
  Bash: 'ejecuta comandos',
  Write: 'escribe archivos',
  Edit: 'modifica archivos',
  MultiEdit: 'modifica archivos',
  NotebookEdit: 'modifica archivos',
  WebFetch: 'usa la red',
  WebSearch: 'usa la red'
};

export function parseRepo(arg) {
  const m = /^(?:https?:\/\/github\.com\/)?([\w.-]+)\/([\w.-]+?)(?:\.git)?\/?$/.exec(String(arg || '').trim());
  if (!m || m[1] === '.' || m[1] === '..' || m[2] === '.' || m[2] === '..') return null;
  return { owner: m[1], repo: m[2], full: m[1] + '/' + m[2] };
}

// Frontmatter YAML mínimo: claves de primer nivel, valores de una línea o listas con «- ».
export function parseFrontmatter(texto) {
  const t = String(texto || '').replace(/^﻿/, '').replace(/\r\n?/g, '\n');
  const m = /^---\n([\s\S]*?)\n---(?:\n|$)/.exec(t);
  if (!m) return null;
  const datos = {};
  let clave = null;
  for (const linea of m[1].split('\n')) {
    const kv = /^([A-Za-z][\w-]*):\s*(.*)$/.exec(linea);
    if (kv) {
      clave = kv[1];
      const v = kv[2].trim();
      datos[clave] = v === '' || v === '|' || v === '>' ? [] : quitarComillas(v);
      continue;
    }
    const item = /^\s+-\s+(.*)$/.exec(linea);
    if (item && clave && Array.isArray(datos[clave])) datos[clave].push(quitarComillas(item[1].trim()));
  }
  return datos;
}

function quitarComillas(v) {
  return /^(["']).*\1$/.test(v) ? v.slice(1, -1) : v;
}

// «Read, Grep», «Bash(git status:*) Read», «[Read, Grep]» o una lista YAML → ['Read','Grep',...]
export function parseAllowedTools(valor) {
  if (valor == null) return null;
  if (Array.isArray(valor)) return valor.flatMap((v) => parseAllowedTools(v)).filter(Boolean);
  let s = String(valor).trim();
  if (s.startsWith('[') && s.endsWith(']')) s = s.slice(1, -1);
  const out = [];
  let actual = '';
  let nivel = 0;
  for (const c of s) {
    if (c === '(') nivel++;
    if (c === ')') nivel = Math.max(0, nivel - 1);
    if (nivel === 0 && (c === ',' || /\s/.test(c))) {
      if (actual.trim()) out.push(quitarComillas(actual.trim()));
      actual = '';
    } else actual += c;
  }
  if (actual.trim()) out.push(quitarComillas(actual.trim()));
  return out;
}

export function nombreBase(tool) {
  return String(tool).split('(')[0].trim();
}

// Rutas de SKILL.md en el árbol de git (fuera de carpetas ocultas y node_modules).
export function skillPaths(tree) {
  return (tree || [])
    .filter((e) => e.type === 'blob' && /(^|\/)SKILL\.md$/.test(e.path))
    .filter((e) => !e.path.split('/').some((p) => p === 'node_modules' || (p.startsWith('.') && p !== '.claude')))
    .map((e) => e.path)
    .sort();
}

// Scripts dentro de carpetas que tienen SKILL.md: código que la skill puede pedir ejecutar.
export function scriptsEnSkills(tree, paths) {
  const dirs = paths.map((p) => p.replace(/(^|\/)SKILL\.md$/, '')).filter((d) => d !== '');
  const raiz = paths.includes('SKILL.md');
  return (tree || []).filter(
    (e) => e.type === 'blob' && /\.(sh|bash|zsh|py|js|mjs|cjs|ts|rb|ps1)$/i.test(e.path) &&
      (raiz || dirs.some((d) => e.path.startsWith(d + '/')))
  ).length;
}

export function analizarSkills(tree, textos) {
  const paths = skillPaths(tree);
  const herramientas = new Set();
  const riesgos = new Set();
  let sinRestriccion = 0;
  let sinFrontmatter = 0;
  const licencias = new Set();
  for (const p of paths) {
    if (!(p in textos)) continue;
    const fm = parseFrontmatter(textos[p]);
    if (!fm) { sinFrontmatter++; continue; }
    if (fm.license && typeof fm.license === 'string') licencias.add(fm.license);
    const tools = parseAllowedTools(fm['allowed-tools'] ?? fm.allowed_tools);
    if (!tools || !tools.length) { sinRestriccion++; continue; }
    for (const t of tools) {
      herramientas.add(t);
      const r = RIESGO[nombreBase(t)];
      if (r) riesgos.add(r);
    }
  }
  return {
    total: paths.length,
    leidas: paths.filter((p) => p in textos).length,
    sinRestriccion,
    sinFrontmatter,
    herramientas: [...herramientas].sort(),
    riesgos: [...riesgos].sort(),
    licenciasEnSkills: [...licencias].sort(),
    scripts: scriptsEnSkills(tree, paths)
  };
}

export function mesesDesde(iso, ahora) {
  const t = Date.parse(iso);
  return Number.isNaN(t) ? null : Math.floor((ahora - t) / (1000 * 60 * 60 * 24 * 30.44));
}

export function resumirRepo({ repo, tree, truncado, textos }, ahora = Date.now()) {
  const skills = analizarSkills(tree, textos || {});
  const meses = mesesDesde(repo.pushed_at, ahora);
  const licencia = repo.license ? (repo.license.spdx_id && repo.license.spdx_id !== 'NOASSERTION' ? repo.license.spdx_id : 'otra') : null;
  const avisos = [];
  if (!licencia) avisos.push('sin licencia en el repo');
  if (repo.archived) avisos.push('archivado');
  if (meses !== null && meses >= 12) avisos.push('sin cambios desde hace ' + meses + ' meses');
  if (repo.fork) avisos.push('es un fork');
  if (!skills.total) avisos.push('no tiene SKILL.md');
  if (truncado) avisos.push('árbol muy grande: GitHub no lo devolvió entero');
  if (skills.leidas < skills.total) avisos.push('leídas ' + skills.leidas + ' de ' + skills.total + ' skills');
  if (skills.sinRestriccion) avisos.push(skills.sinRestriccion + ' skill(s) sin allowed-tools: pueden usar cualquier herramienta permitida en tu sesión');
  return {
    repo: repo.full_name,
    descripcion: repo.description || '',
    licencia,
    estrellas: repo.stargazers_count,
    issuesAbiertos: repo.open_issues_count,
    ultimoCambio: String(repo.pushed_at || '').slice(0, 10),
    meses,
    archivado: Boolean(repo.archived),
    skills,
    avisos
  };
}

function celdas(r) {
  const s = r.skills;
  return [
    ['Licencia', r.licencia || '—' + (s.licenciasEnSkills.length ? ' (en skills: ' + s.licenciasEnSkills.length + ')' : '')],
    ['Estrellas', String(r.estrellas)],
    ['Issues abiertos', String(r.issuesAbiertos)],
    ['Último cambio', r.ultimoCambio + (r.meses === null ? '' : r.meses < 1 ? ' (este mes)' : ' (hace ' + r.meses + ' m)')],
    ['Archivado', r.archivado ? 'sí' : 'no'],
    ['Skills (SKILL.md)', String(s.total)],
    ['Sin allowed-tools', s.leidas ? s.sinRestriccion + ' de ' + s.leidas : '—'],
    ['Herramientas pedidas', s.herramientas.length ? s.herramientas.map(nombreBase).filter((v, i, a) => a.indexOf(v) === i).join(', ') : '—'],
    ['Acceso extra', s.riesgos.length ? s.riesgos.join(', ') : '—'],
    ['Scripts en skills', String(s.scripts)]
  ];
}

function cortar(t, n) {
  return t.length > n ? t.slice(0, n - 1) + '…' : t;
}

export function formatear(resumenes, ancho = 28) {
  const filas = resumenes.map(celdas);
  const etiquetas = filas[0].map((f) => f[0]);
  const w0 = Math.max(...etiquetas.map((e) => e.length));
  const pad = (t, n) => t + ' '.repeat(Math.max(0, n - [...t].length));
  const L = [];
  L.push((pad('', w0) + '  ' + resumenes.map((r) => pad(cortar(r.repo, ancho), ancho)).join('  ')).trimEnd());
  etiquetas.forEach((e, i) => {
    L.push(pad(e, w0) + '  ' + filas.map((f) => pad(cortar(f[i][1], ancho), ancho)).join('  ').trimEnd());
  });
  for (const r of resumenes) {
    if (r.avisos.length) {
      L.push('', r.repo + ':');
      r.avisos.forEach((a) => L.push('  ! ' + a));
    }
  }
  L.push('', 'Orientativo: no es una auditoría de seguridad. Lee las skills antes de instalarlas.');
  return L.join('\n');
}
