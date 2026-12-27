# Resultado de la primera prueba integral del parser

## Ejecución

- Fixture: `prototype/fixtures/case-study-001.event.log`
- Procedencia: Event Log de una partida real aportado por el usuario; jugador observado: K0BR4X.
- Entorno de ejecución: Node.js 22.16.0.
- Comando de pruebas: `node --test prototype/event-log-parser.test.mjs`
- Resultado local reproducido con el parser y la muestra: 8 pruebas superadas, 0 fallidas.
- Líneas/eventos no vacíos del fixture: 159.
- Líneas clasificadas por el prototipo: 159.
- Líneas clasificadas como `unknown`: 0.

## Conteo por tipo textual

| Tipo | Cantidad |
|---|---:|
| duel_started | 1 |
| draw_count | 1 |
| card_drawn | 8 |
| turn | 5 |
| phase | 22 |
| summon_or_set | 14 |
| activation_or_chain | 23 |
| card_or_zone_event | 31 |
| chain_summary | 19 |
| deck_shuffle | 9 |
| anonymous_draw | 3 |
| player_event | 5 |
| target | 7 |
| direct_attack | 3 |
| life_point_loss | 3 |
| effect_choice | 2 |
| card_state_change | 1 |
| negation | 1 |
| duel_ended | 1 |

## Comprobaciones de integración

La prueba verifica:

- Los cinco turnos y sus jugadores, en el orden registrado.
- Tres ataques directos de Shiloh contra K0BR4X.
- Daños registrados de 2500, 3000 y 2500 LP.
- Victoria final de Shiloh.
- Cinco acciones de Set de cartas anónimas representadas como `[A card]`.
- Tres robos genéricos sin identidad de carta.
- Ninguna línea se descarta ni queda sin clasificar en esta muestra.

## Qué significa y qué NO significa

**159/159 clasificadas no equivale a 159/159 interpretadas semánticamente.** La clasificación textual solo indica que cada línea cayó en una categoría del parser. Por ejemplo, `player_event`, `card_or_zone_event` y `activation_or_chain` todavía agrupan operaciones distintas y no prueban por sí solas qué efecto se resolvió, qué coste se pagó o qué estado resultó.

Tampoco se ha reconstruido todavía una instantánea completa de mano, campo, Cementerio, destierro, Deck y Extra Deck. Las cartas anónimas siguen anónimas; los resúmenes `Chain n` no deben confundirse con nuevas activaciones; y el número visible de cadena no es un ID global.

## Siguiente hito técnico

1. Descomponer eventos compuestos en acción, movimiento de zona y dato auxiliar.
2. Extraer explícitamente zonas de origen/destino, sin deducir efectos de reglas solo por el texto.
3. Introducir IDs internos de ventana/cadena y relaciones entre activación, objetivo, negación y resolución.
4. Construir un reducer que mantenga estado parcial y procedencia por carta.
5. Validar transiciones con reglas/scripts de cartas antes de habilitar recomendaciones de jugadas.

**Conclusión:** el prototipo cubre las formas textuales de esta muestra de regresión, pero aún no es un reconstruidor de estado ni un verificador de legalidad.
