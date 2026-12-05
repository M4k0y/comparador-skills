# comparador-skills

Compara de 2 a 4 repos de GitHub con skills (`SKILL.md`) antes de instalar uno: licencia, actividad, qué herramientas piden sus skills (`allowed-tools`) y cuántos scripts traen. Sin dependencias, Node 18 o superior.

```bash
npx github:M4k0y/comparador-skills anthropics/skills Jeffallan/claude-skills
```

Salida real (5 de diciembre de 2026, recortada):

```
                      anthropics/skills             Jeffallan/claude-skills
Licencia              — (en skills: 1)              MIT
Último cambio         2026-12-04 (este mes)         2026-12-04 (este mes)
Skills (SKILL.md)     20                            72
Sin allowed-tools     20 de 20                      29 de 30
Herramientas pedidas  —                             Glob, Grep, Read
Acceso extra          —                             —
Scripts en skills     80                            0

anthropics/skills:
  ! sin licencia en el repo
  ! 20 skill(s) sin allowed-tools: pueden usar cualquier herramienta permitida en tu sesión
```

También acepta URLs (`https://github.com/usuario/repo`). Para usarlo en un script, `--json`.

## Qué mira

- **Repo:** licencia que detecta GitHub, estrellas, issues abiertos, fecha del último cambio, si está archivado o es un fork.
- **Skills:** cuenta los archivos `SKILL.md` y lee su cabecera (frontmatter). De `allowed-tools` saca las herramientas que piden y marca las que dan acceso extra: `Bash` (ejecuta comandos), `Write`/`Edit` (cambia archivos), `WebFetch`/`WebSearch` (usa la red).
- **Sin `allowed-tools`:** una skill que no lo declara no se limita a nada: puede usar cualquier herramienta que tu sesión ya permita. Es lo más habitual, y se avisa.
- **Scripts:** archivos `.sh`, `.py`, `.js`, `.ts`, `.rb`, `.ps1`… dentro de carpetas de skills.

Códigos de salida: `0` bien, `1` error de GitHub (repo inexistente, límite, sin conexión), `2` error de uso.

## Límites

- **No es una auditoría de seguridad.** No lee el código de los scripts ni el cuerpo de las skills; solo resume lo que declaran. Léelas antes de instalarlas.
- Lee como mucho 30 `SKILL.md` por repo (los primeros por orden alfabético) y lo indica; el recuento total sí es completo.
- Ignora `node_modules` y las carpetas ocultas (`.gemini/`, `.github/`…) salvo `.claude/`. En `.gemini/` y similares suele haber copias de las mismas skills para otras herramientas.
- Si el repo es enorme, GitHub puede devolver el árbol incompleto; se avisa.
- Sin token, la API de GitHub permite 60 consultas por hora y cada repo gasta 2. Con la variable `GITHUB_TOKEN` el límite sube. Los `SKILL.md` se descargan de `raw.githubusercontent.com`, que no gasta consultas.
- Solo repos públicos.

## Privacidad

Solo hace peticiones a GitHub. Si defines `GITHUB_TOKEN`, se envía únicamente a `api.github.com` y nunca se imprime. No guarda nada.

Tests: `npm test`. Licencia: MIT.
