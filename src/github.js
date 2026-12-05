// Descarga de GitHub: 2 consultas a la API por repo + los SKILL.md desde raw (no cuentan en el límite de la API).
import { skillPaths, MAX_SKILLS_LEIDAS } from './comparador.js';

export class ErrorGitHub extends Error {}

const API = 'https://api.github.com';
const RAW = 'https://raw.githubusercontent.com';

export async function descargarRepo({ owner, repo }, { api = API, raw = RAW, token, fetchFn = fetch } = {}) {
  const cabeceras = { 'User-Agent': 'comparador-skills', Accept: 'application/vnd.github+json' };
  if (token) cabeceras.Authorization = 'Bearer ' + token;

  async function pedirJSON(url, que) {
    let res;
    try {
      res = await fetchFn(url, { headers: cabeceras });
    } catch {
      throw new ErrorGitHub('No hay conexión con GitHub (' + que + ').');
    }
    if (res.status === 404) throw new ErrorGitHub(owner + '/' + repo + ': no existe o es privado.');
    if ((res.status === 403 || res.status === 429) && res.headers.get('x-ratelimit-remaining') === '0') {
      const reset = Number(res.headers.get('x-ratelimit-reset'));
      const hora = reset ? new Date(reset * 1000).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' }) : 'dentro de un rato';
      throw new ErrorGitHub('Límite de la API de GitHub agotado (60 consultas/hora sin token). Vuelve a probar a las ' + hora + ' o define GITHUB_TOKEN.');
    }
    if (!res.ok) throw new ErrorGitHub('GitHub respondió ' + res.status + ' al pedir ' + que + ' de ' + owner + '/' + repo + '.');
    return res.json();
  }

  const r = await pedirJSON(api + '/repos/' + owner + '/' + repo, 'el repo');
  const rama = r.default_branch || 'main';
  const arbol = await pedirJSON(api + '/repos/' + owner + '/' + repo + '/git/trees/' + encodeURIComponent(rama) + '?recursive=1', 'el árbol de archivos');
  const tree = arbol.tree || [];

  const textos = {};
  const paths = skillPaths(tree).slice(0, MAX_SKILLS_LEIDAS);
  await Promise.all(paths.map(async (p) => {
    const url = raw + '/' + owner + '/' + repo + '/' + encodeURIComponent(rama) + '/' + p.split('/').map(encodeURIComponent).join('/');
    try {
      const res = await fetchFn(url, { headers: { 'User-Agent': 'comparador-skills' } });
      if (res.ok) textos[p] = (await res.text()).slice(0, 64 * 1024);
    } catch { /* una skill que no se puede leer cuenta como no leída */ }
  }));

  return { repo: r, tree, truncado: Boolean(arbol.truncated), textos };
}
