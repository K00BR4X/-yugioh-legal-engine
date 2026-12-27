# Investigación: lectura del estado del campo en vivo de Dueling Nexus

## Objetivo

Obtener durante el duelo el estado espacial real del campo (jugador/controlador, zona, índice de casilla, posición y carta visible), sin depender de replays, capturas manuales ni de que el Event Log incluya coordenadas.

La prioridad es investigar la interfaz activa de Dueling Nexus 3.0. El Event Log sigue siendo una fuente de eventos, pero no debe ser la única fuente de estado.

## Hallazgo técnico: cliente histórico

El userscript público **Dueling Nexus Theme** de Greasy Fork contiene código que escucha eventos sobre elementos `.game-field-zone`. En el callback lee:

- `data-player`
- `data-location`
- `data-index`

Después llama a `T(player, location, index)` para recuperar el objeto carta y consulta `card.l` (materiales superpuestos).

El mismo script define constantes históricas `GameLocations` para ubicaciones como Deck, Hand, Field Monster, Field Spell/Trap, GY y Banished.

Fuente: https://greasyfork.org/en/scripts/392638-dueling-nexus-theme/code

**Qué demuestra:** en una versión histórica, el DOM del campo exponía coordenadas de jugador/ubicación/índice y el cliente mantenía una función interna para resolver la carta correspondiente. Es una prueba de concepto muy relevante para extracción en vivo.

**Qué NO demuestra:** que Dueling Nexus 3.0 conserve los mismos selectores, atributos, función global, modelo de datos o semántica de índices. No debemos codificar el adaptador nuevo suponiendo que `.game-field-zone` o `T()` siguen vigentes.

## Contexto de versión

El anuncio oficial de Dueling Nexus 3.0 afirma que el cliente fue reconstruido desde cero y que se mejoró la presentación del Game Log. También describe cambios del cliente y futuras reconstrucciones de componentes. Esto hace especialmente importante verificar los selectores históricos en la versión actual.

Fuente: https://duelingnexus.com/blog/dueling-nexus-3-0-building-the-best-yugioh-simulator/

## Estrategia de extracción, por orden de preferencia

1. **Estado interno del cliente:** identificar el store/objeto de estado que representa el duelo y leerlo de forma pasiva.
2. **DOM del campo:** si el DOM actual contiene atributos estables de jugador, ubicación e índice, usarlos como adaptador de lectura.
3. **Mensajes de red/WebSocket:** inspeccionar en DevTools los mensajes que el cliente recibe y comprobar si contienen eventos o snapshots de estado. No asumir nombres de protocolo ni interceptar/modificar mensajes de juego.
4. **Percepción visual:** último recurso para información que no esté expuesta estructuralmente; no debe requerir capturas manuales frecuentes.

La integración debe ser de solo lectura. No debe enviar comandos al juego, alterar acciones, automatizar jugadas ni acceder a información oculta que el cliente del usuario no tenga autorizada/visible.

## Protocolo de inspección en Dueling Nexus 3.0

En una sesión de prueba, con DevTools abierto:

1. Inspeccionar el elemento raíz del campo y determinar si cada casilla está representada por un nodo DOM.
2. Buscar atributos de jugador/controlador, ubicación, índice/slot, posición de batalla y código/identidad de carta.
3. Comparar un nodo vacío con uno ocupado y observar cómo cambia al invocar, mover, cambiar posición, devolver o retirar una carta.
4. Revisar si el DOM representa por separado las dos Extra Monster Zones compartidas.
5. En Network, filtrar WS y Fetch/XHR; identificar mensajes entrantes que cambien al mismo tiempo que las acciones del duelo. Guardar muestras redactadas, sin tokens, cookies, IDs de cuenta ni datos privados.
6. Comprobar qué información ve cada jugador: no usar datos de servidor o del rival que el propio cliente no muestre legítimamente.
7. Repetir después de un cambio de fase y después de una cadena para detectar actualizaciones incrementales y snapshots.

## Contrato del adaptador en vivo

Cada observación debe conservar:

- `source: "dueling_nexus_live_dom" | "dueling_nexus_client_state" | "dueling_nexus_network"`
- `observedAt` y secuencia monotónica local
- `duelId` efímero si está disponible y es seguro conservarlo
- `controller` / `boardSide`
- `zone` y `slotIndex`
- `cardCode` o identidad solo si es visible/conocida para el jugador
- `position` (ATK/DEF y orientación) si se expone
- `certainty`, `visibility` y evidencia de origen

La geometría física canónica se calcula en una capa posterior a partir de la zona y el índice verificados. No convertir un índice desconocido en una columna supuesta.

## Criterios de aceptación

- Detecta de forma continua ocupación y vaciado de casillas durante una partida, sin intervención manual.
- Distingue jugador/campo propio y rival.
- Distingue Monster Zones, Spell & Trap Zones, Field Zone, GY, banishment, hand, deck y Extra Deck cuando la fuente lo permita.
- Conserva índice de casilla real; no deduce slot por orden visual del DOM.
- Modela las Extra Monster Zones como casillas compartidas.
- Detecta cambios de posición y cartas equipadas/materiales cuando estén expuestos.
- No filtra ni inventa identidades ocultas.
- Si el cliente cambia o un campo no está disponible, emite estado desconocido y degrada de forma segura.
- No interfiere con el duelo ni automatiza entradas.

## Estado actual y siguiente paso

**Investigación abierta.** Se ha encontrado una prueba histórica de que el cliente de Dueling Nexus exponía `player/location/index` en el DOM, pero no se ha inspeccionado una sesión viva de DN 3.0 ni se ha validado ningún selector o protocolo actual.

Siguiente paso: inspeccionar el DOM y los mensajes de red de una partida de prueba en DN 3.0, registrar muestras mínimas y construir un adaptador solo después de confirmar el contrato real.
