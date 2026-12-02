# Evidencias del uso de los agentes de IA en el primer proyecto (Eje Turismo)

Este documento reúne evidencia verificable del uso del sistema de agentes en el proyecto Eje Turismo. Cada afirmación cita el archivo del que sale. Las cifras se contaron con búsquedas (Grep y Glob) sobre el repositorio el 2026-12-02. El registro de decisiones congeladas se nombra así, sin su ruta literal, y está en la carpeta `docs/`.

Marcas: **Confirmado** sale de un archivo citado; **Inferido** es una lectura del autor del documento que no aparece así en la fuente; **Pendiente** no tiene registro en archivos.

## 1. Agentes y skills usados

Los agentes son genéricos y están instalados en `~/.claude/agents/`; las reglas propias del proyecto para cada uno están en `docs/guia-agentes.md` (Confirmado, `CLAUDE.md`, sección "Sistema de agentes").

| Agente | Rol | Modelo | Skills | Escribe en | Fuente |
| --- | --- | --- | --- | --- | --- |
| orchestrator | Sesión principal (`claude --agent orchestrator`). Coordina las fases, delega, lleva las compuertas y las dudas a la usuaria y registra decisiones. No escribe código ni documentos | sonnet | (ninguna precargada) | Solo agrega filas al registro de decisiones congeladas y líneas a `progress.md` en el ciclo en paralelo | `~/.claude/agents/orchestrator.md` |
| product-manager | Convierte el contexto aprobado en brief, requisitos y lista de funcionalidades | opus | write-product-brief, write-requirements | `docs/01-brief.md`, `docs/02-requisitos.md`, `feature_list.json` | `~/.claude/agents/product-manager.md` |
| architect | Componentes, modelo de datos, contrato OpenAPI y ADR | opus | write-architecture | `docs/03-arquitectura.md`, `api/openapi.yaml`, `docs/adr/` | `~/.claude/agents/architect.md` |
| readiness-reviewer | Revisa si brief, requisitos y arquitectura están listos; emite PASS, CONCERNS o FAIL | opus | check-implementation-readiness | `docs/04-readiness.md` | `~/.claude/agents/readiness-reviewer.md` |
| developer | Modos inicializar, contrato, implementar, corregir e integrar: una funcionalidad a la vez, con pruebas, commit y línea en `progress.md` | sonnet | project-initializer (inicializar), done-contract (contrato) | código, `contracts/<id>.md`, `progress.md`, `init.sh` | `~/.claude/agents/developer.md` |
| developer-paralelo | Implementa una funcionalidad con contrato aprobado en un worktree git y rama propios, a la vez que otras | sonnet | (las del stack, con Skill) | su worktree y rama | `~/.claude/agents/developer-paralelo.md` |
| qa-evaluator | Evaluador independiente y escéptico sin navegador: revisa contratos (modo revisar-contrato) y evalúa con pruebas y peticiones HTTP (modo evaluar). Junto con qa-evaluator-ui, único que cambia `passes` | sonnet | done-contract (revisar-contrato), qa-report (evaluar) | sección "Revisión QA" del contrato, `qa/<id>.md`, campo `passes` | `~/.claude/agents/qa-evaluator.md` |
| qa-evaluator-ui | Igual de independiente, con navegador (Playwright), para contratos con criterios de pantalla | sonnet | qa-report; servidor MCP de Playwright (`@playwright/mcp@0.0.84`) | `qa/<id>.md`, campo `passes` | `~/.claude/agents/qa-evaluator-ui.md` |
| Explore | Búsqueda de solo lectura en el código (apoyo del orquestador) | haiku | — | nada | `~/.claude/agents/Explore.md` |

Elección del evaluador: si el contrato tiene un criterio verificado con "Playwright", evalúa qa-evaluator-ui; si no, qa-evaluator en modo evaluar, que gasta menos (Confirmado, `~/.claude/agents/orchestrator.md`, sección "Evaluador de QA").

Reglas del proyecto por agente (Confirmado, `docs/guia-agentes.md`): el product-manager prioriza registrar contenido, organizarlo y consultarlo por Telegram; el architect diseña para serverless y versión publicada más versión pendiente de cada ficha; el readiness-reviewer rechaza decisiones de stack no confirmadas; el developer pone todo control de permisos en el backend con prueba; qa-evaluator tiene 10 pruebas obligatorias del dominio (separación por negocio, visitante sin acciones de otros roles, versión anterior visible hasta aprobar, entre otras).

Topes de turnos por agente (`maxTurns`, Confirmado en la cabecera de cada archivo de `~/.claude/agents/`): product-manager 30, readiness-reviewer 30, architect 40, qa-evaluator 50, qa-evaluator-ui 50, developer 80, developer-paralelo 80, Explore 25.

## 2. Flujo de trabajo

Fuente principal: `~/.claude/agents/orchestrator.md`, complementada por `CLAUDE.md` (secciones "Flujo" y "Mapa del repositorio"). Todo lo de esta sección es Confirmado salvo que se marque otra cosa.

### 2.1 Fases del modo proyecto

| Fase | Agente | Entrega | Para avanzar | Evidencia en este proyecto |
| --- | --- | --- | --- | --- |
| 1. Brief y requisitos | product-manager | `docs/01-brief.md`, `docs/02-requisitos.md`, `feature_list.json` | Compuerta 1 | D-001 (2026-11-14): "Compuerta 1 aprobada: brief, requisitos y feature_list.json (33 funcionalidades)" |
| 2. Arquitectura | architect | `docs/03-arquitectura.md`, `api/openapi.yaml`, `docs/adr/` | Pasa a fase 3 | 21 ADR en `docs/adr/` |
| 3. Preparación | readiness-reviewer | `docs/04-readiness.md` | PASS, o CONCERNS aceptado, y Compuerta 2. FAIL vuelve al responsable (máximo 3 iteraciones) | `docs/04-readiness.md`: revisión base del 2026-11-14 con veredicto PASS en la iteración 3; D-060 "Compuerta 2 aprobada" |
| 4. Inicialización | developer, modo inicializar | esqueleto, `init.sh`, `progress.md`, commit inicial | `init.sh` corre sin errores | Primera línea de `progress.md` (2026-11-15, "inicialización") |
| 5. Ciclo por funcionalidad | developer y qa-evaluator o qa-evaluator-ui | `contracts/<id>.md`, código, `qa/<id>.md` | `"passes": true` | 51 contratos y 51 informes por funcionalidad |

El proyecto pasó dos veces por las fases 1 a 3: la entrega base (F001 a F038) y la "ampliación del visitante" (F039 a F054). La ampliación tuvo su propia Compuerta 1 (D-230, 16 funcionalidades nuevas) y su propia Compuerta 2 con CONCERNS aceptado por la usuaria (D-247). Fuentes: registro de decisiones congeladas y `docs/04-readiness.md`, sección "Ampliación del visitante".

### 2.2 Compuertas con aprobación de la usuaria
- El orquestador se detiene y pide un sí explícito. En la Compuerta 1 muestra las preguntas abiertas del brief y el número de funcionalidades; en la Compuerta 2, el veredicto de preparación y sus hallazgos.
- Sin un sí no avanza. Al aprobarse, la compuerta se registra como decisión congelada (D-001, D-060, D-230 y D-247 en este proyecto).
- Principio de fondo (`CLAUDE.md`, "Reglas de trabajo"): la IA propone; la usuaria decide y valida.

### 2.3 Ciclo por funcionalidad
1. El orquestador elige en `feature_list.json` la funcionalidad con `"passes": false` de mayor prioridad.
2. **Contrato.** developer (modo contrato) propone `contracts/<id>.md`: alcance, fuera de alcance, criterios PASA/FALLA y cómo se verifica cada uno. No escribe código.
3. **Revisión de QA.** qa-evaluator (modo revisar-contrato) escribe "Revisión QA (n)" con APROBADO o los cambios exactos. Si pide cambios, vuelve al paso 2. Tope: 3 revisiones; después el orquestador se detiene y explica a la usuaria en qué no hay acuerdo.
4. **Implementación.** developer (modo implementar): código, pruebas, commit y una línea en `progress.md`.
5. **Evaluación.** qa-evaluator o qa-evaluator-ui escribe `qa/<id>.md` con PASA o FALLA.
6. **Corrección.** Si FALLA, developer (modo corregir) recibe la ruta del informe y se vuelve al paso 5. Tope: 3 intentos, contados por las líneas de `progress.md` con ese id y "corregir"; después el orquestador se detiene y explica qué falla.
7. Si PASA, el evaluador cambia `passes` a `true` y el orquestador pregunta si se sigue con la siguiente. Recomienda una o dos funcionalidades por ventana de uso.

Al empezar cada sesión de código se lee `progress.md`, `git log --oneline -10` y se ejecuta `./init.sh` (`CLAUDE.md`, "Flujo").

### 2.4 Ciclo en paralelo (2 o 3 funcionalidades a la vez)
- Condición: funcionalidades con `passes: false`, con su `depends_on` ya en `true` y que no comparten entidades, endpoints ni pantallas según la trazabilidad de `docs/03-arquitectura.md`. Ante cualquier duda, se va de una en una.
- Contratos en paralelo (developer y luego qa-evaluator), con el mismo tope de 3 revisiones. Con todos aprobados, el orquestador hace commit de los contratos y comprueba que el árbol quede limpio, porque los worktrees parten del último commit.
- Un developer-paralelo por funcionalidad, en su worktree y rama. La integración es de a una, por prioridad, con `git merge --no-ff`; si hay conflicto, developer en modo integrar (máximo 3 intentos).
- QA va de a uno sobre `main`, porque las funcionalidades comparten puertos y base de datos.
- Advertencia del propio agente: el paralelo no ahorra tokens; gasta lo mismo en menos tiempo y consume más rápido el límite de uso.
- Evidencia: `progress.md`, línea del 2026-12-01 de F049, implementada en la rama `worktree-agent-aaf4d14b65d9d3b1d`.

### 2.5 Reglas de dudas (máximo 3 rondas)
- Los subagentes no hablan con la usuaria: si les falta información se detienen y reportan la duda como pendiente (`CLAUDE.md`, "Reglas de trabajo").
- El orquestador junta todas las dudas de la fase en una ronda numerada, cada una con su opción recomendada.
- Rondas 1 y 2: preguntas abiertas. Ronda 3: cada duda restante va cerrada ("sí a la recomendada" o una alternativa). Después de la ronda 3 no se pregunta más; lo que siga sin respuesta queda Pendiente y, si bloquea, el flujo se detiene.
- La ronda se registra en la columna "Ronda" del registro de decisiones congeladas. Ejemplo: `docs/04-readiness.md` (línea 197) dice "Las rondas de la fase 3 se agotaron. Los valores Inferidos quedan como valores por defecto no bloqueantes (D-059) y no se reabren."

### 2.6 Decisiones congeladas
- Cada decisión de la usuaria (respuesta a una duda, compuerta aprobada, fuera de alcance confirmado) se agrega como una fila `| D-NNN | fase | ronda | decisión | fecha |`, solo con `>>`.
- La cabecera del registro dice: "Ninguna fila se edita, se borra ni se reemplaza; un hook lo impide. Si una tarea contradice una decisión, el agente se detiene y lo reporta."
- Para los evaluadores, romper una decisión es FALLA (`~/.claude/agents/qa-evaluator.md`, línea 12).
- Ejemplo de decisión que se respetó después: D-030 sacó F019, F025 y F026 de la entrega; D-209 y D-218, al aprobar la ampliación, repiten que no se reviven. Por eso los id de `feature_list.json` no son consecutivos.

### 2.7 Estado en archivos y roles de escritura
El estado vive en archivos, no en la memoria de la conversación: el orquestador lee `progress.md`, `feature_list.json`, `docs/`, `contracts/`, `qa/` y git antes de decidir, y en las órdenes pasa rutas, no contenidos (`~/.claude/agents/orchestrator.md`, "Principios").

| Archivo | Quién escribe |
| --- | --- |
| `docs/00-contexto-producto.md`, `docs/guia-agentes.md` | Solo la usuaria |
| Registro de decisiones congeladas | El orquestador agrega filas; nadie modifica |
| `docs/01-brief.md`, `docs/02-requisitos.md` | product-manager |
| `docs/03-arquitectura.md`, `docs/adr/`, `api/openapi.yaml` | architect |
| `docs/04-readiness.md` | readiness-reviewer |
| `feature_list.json` | product-manager crea; solo qa-evaluator o qa-evaluator-ui cambian `passes` |
| `contracts/<id>.md` | developer propone; qa-evaluator revisa |
| `qa/<id>.md` | qa-evaluator o qa-evaluator-ui |
| `progress.md`, `init.sh` | developer |

Fuente: `CLAUDE.md`, "Mapa del repositorio".

### 2.8 Diagrama

```mermaid
flowchart TD
    U([Usuaria]) -->|claude --agent orchestrator| O[orchestrator]
    O --> PM[product-manager<br/>brief, requisitos, feature_list.json]
    PM --> C1{Compuerta 1<br/>aprobación de la usuaria}
    C1 -->|sí| AR[architect<br/>arquitectura, OpenAPI, ADR]
    AR --> RR[readiness-reviewer<br/>04-readiness.md]
    RR -->|FAIL, máx. 3| AR
    RR -->|PASS o CONCERNS aceptado| C2{Compuerta 2<br/>aprobación de la usuaria}
    C2 -->|sí| IN[developer: inicializar<br/>init.sh, progress.md]
    IN --> SEL[Elegir F con passes false<br/>de mayor prioridad]
    SEL --> CT[developer: contrato<br/>contracts/id.md]
    CT --> RQ{qa-evaluator:<br/>revisar contrato}
    RQ -->|CAMBIOS, máx. 3 revisiones| CT
    RQ -->|APROBADO| IM[developer: implementar<br/>código, pruebas, commit, progress.md]
    IM --> EV{qa-evaluator o qa-evaluator-ui<br/>qa/id.md}
    EV -->|FALLA, máx. 3 intentos| CO[developer: corregir]
    CO --> EV
    EV -->|PASA: passes true| SEL
    RQ -. sin acuerdo tras 3 .-> U
    EV -. falla tras 3 intentos .-> U
    O -. dudas, máx. 3 rondas .-> U
    U -. decisiones .-> D[(Registro de decisiones<br/>congeladas, solo agregar)]
```

## 3. Evidencias concretas

### 3.1 Un contrato con su revisión de QA: F001 (aviso de privacidad en el bot)
- `progress.md`, línea 10 (2026-11-15, "F001 (contrato)"): "Contrato propuesto en contracts/F001.md con 36 criterios y 5 pendientes".
- `contracts/F001.md`, "Revisión QA (1)" (línea 129): "**Veredicto: CAMBIOS.** [...] Hay un criterio imposible de cumplir, uno que contradice el alcance y varios ambiguos." QA pidió 11 cambios exactos. El primero, bloqueante: el aviso mide unos 9.500 caracteres y el límite de `sendMessage` de Telegram es 4096, así que el criterio "exactamente un mensaje" no se podía cumplir.
- `contracts/F001.md`, "Respuestas a la Revisión QA (1)" (línea 151): respuesta del developer.
- `contracts/F001.md`, "Revisión QA (2)" (línea 173): "**Veredicto: APROBADO.** [...] Los 11 cambios pedidos están atendidos y cada criterio (1 a 40) se marca PASA o FALLA sin interpretación." El contrato pasó de 36 a 40 criterios.
- `progress.md`, línea 11 ("F001 (implementar)"): migración, servicios, webhook y bot; 121 pruebas.
- `qa/F001.md`: veredicto PASA (2026-11-15, commit `bc4f797`). El criterio 1 quedó en "exactamente 3 llamadas a `sendMessage`", la solución al hallazgo bloqueante de la revisión.

Caso límite del tope de 3 revisiones: `contracts/F020.md` (fotografías de una ficha y sus límites) tuvo "Revisión QA (1)" con 18 cambios (línea 191), "Revisión QA (2)" con 4 problemas de precisión (línea 214) y "Revisión QA (3)" APROBADO (línea 230). Se aprobó en la última revisión permitida. `qa/F020.md`: veredicto PASA.

### 3.2 Un informe de QA con FALLA y su corrección: F047 (mapa de lugares publicados)
Secuencia completa, con el tope de 3 intentos usado hasta el final:

| Paso | Qué pasó | Fuente |
| --- | --- | --- |
| Implementación | Mapa en `/mapa` con Leaflet, botón "Mapa" en el bot; commit `c8f2640`, 357 pruebas Playwright en verde | `progress.md`, línea 115 |
| Evaluación 1 | FALLA (informe en el commit `8db7f68`, criterios 5 y 20c) | `progress.md`, línea 116 |
| Corrección 1 | `shell.tsx` y `map-view.tsx`; 8 casos e2e nuevos, 7 de ellos fallan sin la corrección | `progress.md`, línea 116 |
| Evaluación 2 | FALLA en el criterio 20 (fallos 1 a 3) | `progress.md`, línea 117; `qa/F047.md`, tabla "Fallos de la evaluación anterior" |
| Corrección 2 de 3 | Solo `map-view.tsx`; 11 casos nuevos | `progress.md`, línea 117 |
| Evaluación 3 | FALLA, "32 de 33 criterios pasan; falla el 20, parte (c)". El aviso de imágenes sin respuesta aparece a los 16,1 s en lugar de a los 10 s. QA indica la ubicación probable: `src/miniapp/map/map-view.tsx:117-125`, un solo temporizador que cualquier petición reinicia | `qa/F047.md`, líneas 8 y 91 a 106 |
| Decisión de la usuaria | D-270: "se usa el tercer y último intento de corrección del criterio 20c [...]; el contrato de contracts/F047.md no cambia" | Registro de decisiones congeladas, D-270 |
| Corrección 3 de 3 | "cada imagen cumple su propio plazo (sin un temporizador único que cualquier petición reiniciaba)"; 11 casos nuevos | `progress.md`, línea 118 |
| Evaluación 4 | PASA: "Los 33 criterios (más 10a a 10e) pasan y ningún invariante se rompe. `passes` de F047 pasa a `true`." El aviso aparece a los 10,00 s; "Antes aparecía a los 16,1 s." | `qa/F047.md`, líneas 3, 129 y 157 |

Por qué es un buen ejemplo del valor de QA (Confirmado, `qa/F047.md`, línea 104 y observación 2 de la línea 110): QA encontró un fallo que "ya existía en 9ba8fc5 y 275c87f y que las dos evaluaciones anteriores no contaron", y anotó que "Las 376 pruebas e2e pasan con el fallo presente". Las pruebas del developer estaban en verde, pero el evaluador independiente encontró el defecto.

Otros informes con FALLA en algún momento (Grep de "FALLA" en `qa/`): F003, F010, F027, F029, F031, F032, F034, F037, F039, F040 y F047, además de `qa/revision-final.md`. Hay correcciones registradas en `progress.md` para F005, F010, F015, F018, F022, F029, F030, F034, F037, F038, F040 y F047, entre otras.

### 3.3 Hallazgo de la revisión final corregido
- `qa/revision-final.md` (2026-11-21, commit `70b383f`): veredicto "CON HALLAZGOS". H1 (gravedad media): `vercel.json` programaba `/api/v1/internal/cron/outbox`, pero esa ruta no existía. QA no corrigió por su cuenta: "requiere decisión de la usuaria, las decisiones están congeladas".
- `progress.md`, líneas 95 a 97 (D-201 y D-203, "corregir"): "vercel.json solo programa maintenance y retention"; se commitean el documento 03, las ADR afectadas y `qa/revision-final.md`.
- H2 (menor) del mismo informe: las carpetas `qa/evidencia/` estaban excluidas por `.gitignore` aunque la guía de agentes pide guardar las evidencias como entregable.

### 3.4 Decisiones registradas
Ejemplos del registro de decisiones congeladas (texto literal):
- D-001 (fase 1, ronda 1): "Compuerta 1 aprobada: brief, requisitos y feature_list.json (33 funcionalidades)".
- D-008 (fase 1, ronda 1): "P8: si no se acepta el aviso de privacidad no se guarda ningún dato; la usuaria redacta el texto".
- D-030 (fase 1, ronda 3): "recortes de D-012 aplicados: F026, F019 y F025 salen de esta entrega".
- D-060 (fase 3, ronda 3): "Compuerta 2 aprobada: readiness PASS (docs/04-readiness.md)".
- D-247 (fase 3, ronda 1): Compuerta 2 de la ampliación con "readiness CONCERNS aceptado", con `init.sh` en rojo como falla conocida hasta F046.
- D-270 (fase 5, ronda 1): último intento de corrección de F047 (ver 3.2).
- D-284 (fase 5, ronda 1): dudas D1 a D6 de F054 resueltas "en la opción recomendada (A) de contracts/F054.md".

Los contratos usan el patrón de dudas con opción recomendada: el developer las escribe en la sección "Pendientes" y la usuaria responde mediante el orquestador (D-282 para F052 y D-284 para F054).

### 3.5 Líneas de progress.md
- Formato (`progress.md`, línea 5): `| Fecha | Funcionalidad | Qué se hizo | Qué sigue |`.
- Ejemplo de inicialización (línea 7, 2026-11-15): "Esqueleto Next.js/TypeScript según ADR 0013 y 0014, ruta `/api/health` con prueba, [...] `init.sh`", y lo que sigue: "Escribir el contrato de F001 (modo contrato)".
- Ejemplo de corrección con el tope marcado (línea 118): "F047 (corregir, 3 de 3, D-270)".
- Ejemplo de bloqueo reportado sin saltarse una regla (línea 121): "BLOQUEO: el hook `proteger-decisiones.sh` impidió agregar al commit el archivo de decisiones (D-273 a D-275)"; queda para la usuaria.
- Ejemplo de desvíos reportados en lugar de resueltos por cuenta propia (línea 127, F053): "Dos desvíos del contrato, para la usuaria o QA".

## 4. Cifras verificables

Contadas el 2026-12-02 con Grep y Glob. La columna "Cómo se contó" permite repetir cada conteo.

| Dato | Valor | Cómo se contó |
| --- | --- | --- |
| Funcionalidades en `feature_list.json` | 51 (F001 a F054, sin F019, F025 ni F026, retiradas por D-030) | Grep `"id": "F` en `feature_list.json` |
| Funcionalidades con `"passes": true` | 51 de 51 | Grep `"passes": true` en `feature_list.json` |
| Funcionalidades aprobadas en la Compuerta 1 base y en la ampliación | 33 (D-001) y 16 (D-230) | Registro de decisiones congeladas |
| Historias de usuario | 42 | Grep `^#+ HU-\d+` en `docs/02-requisitos.md` |
| Requisitos no funcionales | 28 | Grep `^#+ RNF-\d+` o `^\| RNF-\d+` en `docs/02-requisitos.md` |
| Contratos | 51 | Glob `contracts/F*.md` |
| Contratos con al menos una revisión "CAMBIOS" | 47 | Grep `Veredicto: CAMBIOS` en `contracts/` (68 apariciones en 47 archivos) |
| Contratos con la línea literal "Veredicto: APROBADO" | 45 | Grep `Veredicto: APROBADO` en `contracts/`. Los otros 6 registran la aprobación con otro formato; no se contaron |
| Informes de QA por funcionalidad | 51, más `qa/revision-final.md` | Glob `qa/*.md` |
| Informes que contienen "FALLA" | 11 por funcionalidad, más la revisión final | Grep `FALLA` en `qa/` (cuenta por archivo; incluye informes que hoy dicen PASA y conservan evaluaciones anteriores) |
| Decisiones congeladas | 284 (D-001 a D-284) | Grep `^\| D-\d+` en el registro de decisiones congeladas |
| Decisiones de la fase 5 (ciclo por funcionalidad) | 179 | Grep `^\| D-\d+ \| 5 \|` |
| Decisiones tomadas en la ronda 3 | 55 | Grep `^\| D-\d+ \| \d+ \| 3 \|` |
| ADR | 21 (0001 a 0021) | Glob `docs/adr/*.md` |
| Líneas de trabajo en `progress.md` | 121 | Grep `^\| \d{4}-\d{2}-\d{2} \|` |
| Líneas de corrección en `progress.md` | 27 | Mismo patrón con "corregir" en la columna Funcionalidad |
| Iteraciones de readiness de la entrega base | 3 (PASS en la tercera) | `docs/04-readiness.md`, "Revisión base (2026-11-14, iteración 3)" |

No se incluyó el número de commits porque este agente no tiene acceso a la terminal para ejecutar `git log` (Pendiente).

## 5. Lecciones y límites

### 5.1 Lo que funcionó
- **Separación entre quien construye y quien evalúa.** QA encontró defectos con la suite del developer en verde (F047, sección 3.2) y criterios imposibles antes de escribir código (F001, sección 3.1). Fuente: `qa/F047.md` y `contracts/F001.md`.
- **El contrato como acuerdo previo.** 47 de 51 contratos recibieron al menos un "CAMBIOS" antes de aprobarse (sección 4). Lectura del autor (Inferido): buena parte de la ambigüedad se resolvió antes de implementar y no después.
- **Estado en archivos.** Una sesión interrumpida se pudo retomar desde los archivos: `progress.md`, línea 113 (F043), "Retomada tras la interrupción: único cambio, el criterio 22 de la prueba e2e nueva".
- **Decisiones congeladas.** Las retiradas de alcance (D-030) se respetaron al ampliar (D-209, D-218). Los agentes se detuvieron ante decisiones en lugar de reinterpretarlas (`qa/revision-final.md`, H1).

### 5.2 Límites y topes observados
- **Tope de 3 en cada bucle.** F020 se aprobó en la tercera y última revisión de contrato (`contracts/F020.md`) y F047 pasó en el tercer y último intento de corrección (D-270, `progress.md` línea 118). Sin aprobación en ese punto, el flujo habría vuelto a la usuaria.
- **Tope de turnos (`maxTurns`).** Cada agente tiene un máximo de turnos (sección 1). Un agente que gasta los turnos leyendo archivos grandes termina sin escribir su salida. Esta orden de trabajo incluyó por eso la instrucción "Escribe el archivo pronto y complétalo con Edit; no leas archivos grandes enteros". **Pendiente:** el caso concreto del agente que se agotó leyendo sin escribir no quedó registrado en `progress.md`, en `qa/` ni en el registro de decisiones congeladas; solo se conoce por la orden del orquestador. Debe confirmarlo la usuaria antes de citarlo como evidencia.
- **Archivos largos.** `progress.md` tiene líneas de más de mil caracteres (por ejemplo, la 120) que las búsquedas recortan. El orquestador lee solo el final (`tail -n 15`) y los demás agentes buscan por id (`~/.claude/agents/orchestrator.md`, "Al iniciar cada sesión").
- **Hook del registro de decisiones.** Protege el registro, pero también impidió que el developer lo incluyera en un commit; varias líneas de `progress.md` dicen "el archivo de decisiones queda sin commitear" y la línea 121 lo marca como BLOQUEO para la usuaria.
- **Entorno local frente al real.** Varias evaluaciones aclaran que usaron Telegram simulado, imágenes interceptadas y PostgreSQL local; la prueba con Telegram y OpenStreetMap reales queda para el despliegue (`qa/F047.md`, línea 122; `progress.md`, líneas 119 y 122).
- **Ruido del equipo físico.** Fallas por reposo del equipo (`pmset`) y por `DROP DATABASE` lento se reportaron sin ocultarse (`progress.md`, líneas 106, 120 y 121). El evaluador también reconoció un error propio al sobrescribir logs (`qa/F047.md`, línea 130).
- **El paralelo no ahorra.** Según `~/.claude/agents/orchestrator.md`, el ciclo en paralelo gasta los mismos tokens en menos tiempo y consume más rápido el límite de uso; QA sigue siendo de a uno.
- **Evidencias fuera de git.** Las carpetas `qa/evidencia/` no se versionan (`qa/revision-final.md`, H2). Los logs citados en los informes existen solo en la máquina local.
