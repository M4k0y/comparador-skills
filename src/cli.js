import { parseRepo, resumirRepo, formatear } from './comparador.js';
import { descargarRepo, ErrorGitHub } from './github.js';

const AYUDA = `Uso: comparador-skills <usuario/repo> <usuario/repo> [...] [--json]

Compara de 2 a 4 repos de GitHub con skills (SKILL.md): licencia, actividad,
herramientas que piden (allowed-tools) y scripts que incluyen.

  --json     salida en JSON
  -h         esta ayuda

Sin token: 60 consultas/hora (2 por repo). Con GITHUB_TOKEN en el entorno, más.`;

export async function main(argv, { env = process.env, opciones = {} } = {}) {
  const args = argv.filter((a) => !a.startsWith('-'));
  const flags = argv.filter((a) => a.startsWith('-'));
  if (flags.includes('-h') || flags.includes('--help')) return { codigo: 0, salida: AYUDA };
  const desconocidas = flags.filter((f) => f !== '--json');
  if (desconocidas.length) return { codigo: 2, error: 'Opción desconocida: ' + desconocidas[0] + '\n\n' + AYUDA };
  if (args.length < 2 || args.length > 4) return { codigo: 2, error: 'Indica entre 2 y 4 repos.\n\n' + AYUDA };
  const repos = args.map((a) => [a, parseRepo(a)]);
  const malo = repos.find(([, r]) => !r);
  if (malo) return { codigo: 2, error: '«' + malo[0] + '» no parece un repo. Usa usuario/repo o la URL de GitHub.' };
  const vistos = new Set(repos.map(([, r]) => r.full.toLowerCase()));
  if (vistos.size !== repos.length) return { codigo: 2, error: 'Hay un repo repetido.' };

  try {
    const datos = [];
    for (const [, r] of repos) datos.push(await descargarRepo(r, { token: env.GITHUB_TOKEN, ...opciones }));
    const resumenes = datos.map((d) => resumirRepo(d));
    const json = flags.includes('--json');
    return { codigo: 0, salida: json ? JSON.stringify(resumenes, null, 2) : formatear(resumenes) };
  } catch (e) {
    if (e instanceof ErrorGitHub) return { codigo: 1, error: e.message };
    throw e;
  }
}
