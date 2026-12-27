# Investigación inicial: logs y replays de Dueling Nexus

## Estado de la investigación

**Resultado preliminar, no especificación cerrada del formato.** La documentación pública permite confirmar que Dueling Nexus presenta un Game Log y que la interfaz histórica también distinguía un Event Log. Sin embargo, todavía no se ha obtenido una especificación pública del formato interno, un esquema JSON oficial ni una API documentada para consumir esos eventos.

## Hallazgos confirmados

### 1. Game Log y Event Log son superficies distintas

Un script de personalización de interfaz de Dueling Nexus publicado en Greasy Fork contiene controles separados para mostrar u ocultar:

- Chat Log (ci-ext-log)
- Event Log (ci-ext-event-log)

Esto es evidencia de que, al menos en una versión anterior de la interfaz, existían paneles diferenciados para chat y eventos. No demuestra que los identificadores DOM sigan vigentes en Dueling Nexus 3.0 ni que el Event Log sea exportable o contenga un flujo completo de reglas.

Fuente: https://greasyfork.org/en/scripts/392638-dueling-nexus-theme/code

**Implicación:** no debemos diseñar el parser suponiendo que el texto visible del Game Log es la única fuente o que equivale al Event Log. Hay que inspeccionar ambos en la versión actual y comparar su cobertura.

### 2. Dueling Nexus 3.0 modificó la presentación del Game Log

En su anuncio oficial de Dueling Nexus 3.0, publicado el 3 de noviembre de 2026, el equipo indica que el Game Log recibió mejoras de visibilidad, organización y codificación por colores. El mismo anuncio confirma que TCG SEGOC fue implementado para las banlists TCG y retro compatibles; las reglas OCG SEGOC se mantienen para banlists OCG/OCG Genesys.

Fuente: https://duelingnexus.com/blog/dueling-nexus-3-0-building-the-best-yugioh-simulator/

**Implicación:** el parser debe identificar el formato/banlist del duelo. No se puede tratar SEGOC como una única configuración universal ni inferir el formato solo por el nombre de una carta.

### 3. La integridad de la información oculta es un requisito conocido del simulador

Las notas oficiales de Dueling Nexus mencionan una corrección para evitar que el Game Log revelara a ambos jugadores información que debía permanecer privada para el jugador que activó ciertos efectos (ejemplo citado por el propio equipo: Theorealize).

Fuente: https://duelingnexus.com/blog/battle-pass-season-12/

**Implicación:** el sistema debe consumir únicamente la información que el usuario realmente puede observar en su cliente/log. Los datos omitidos no deben reconstruirse como identidades de cartas. También conviene probar los logs desde la perspectiva de cada jugador para detectar diferencias de visibilidad.

### 4. Replays

La documentación oficial de Dueling Nexus indica que el sistema guarda replays automáticamente durante un periodo limitado y que la versión 3.0 renovó su lista, filtros y navegación. La documentación pública consultada no especifica el formato binario/textual del replay ni una API pública estable para descargarlo y decodificarlo.

Fuentes:
- https://duelingnexus.com/blog/dueling-nexus-partner-program-faq/
- https://duelingnexus.com/blog/dueling-nexus-3-0-building-the-best-yugioh-simulator/

**Implicación:** los replays podrían ser una fuente más estructurada que copiar texto, pero esto sigue siendo una hipótesis de investigación. No se debe basar la arquitectura en una API no documentada.

## Consecuencias para la arquitectura

El adaptador de entrada debe admitir fuentes separadas y conservar la procedencia:

1. **Game Log visible:** texto presentado al jugador; fácil de compartir, pero puede ser incompleto o estar orientado a lectura humana.
2. **Event Log visible:** posible flujo de eventos separado; debe verificarse en la versión actual y analizarse por cobertura.
3. **Replay:** potencial fuente reproducible; formato y accesibilidad aún no verificados.
4. **Aporte manual del usuario:** aclaraciones o datos observados en la interfaz, siempre etiquetados como tales.

No fusionar estas fuentes sin conservar cuál originó cada dato. Si dos fuentes se contradicen, registrar la contradicción y no escoger silenciosamente una versión.

## Plan de verificación empírica

Para cerrar esta investigación se necesita una muestra controlada de duelos en la versión actual de Dueling Nexus:

1. Un duelo de prueba TCG y otro OCG/Genesys para comparar SEGOC.
2. Una activación con coste y selección de objetivo.
3. Una cadena de al menos dos eslabones, con negación y resolución.
4. Una Invocación que genere un efecto desencadenado.
5. Un evento que mueva una carta entre zonas (destrucción/envío/destierro).
6. Una interacción que involucre información privada y su revelación posterior.
7. El mismo replay observado desde las perspectivas de ambos jugadores, si la plataforma lo permite.

Para cada caso, conservar el Game Log y Event Log por separado, junto con capturas del estado visible y el replay asociado si existe. Ocultar nombres de cuenta u otros datos personales antes de compartir muestras.

## Esquema de parser propuesto (provisional)

El parser no debe codificar directamente reglas de Yu-Gi-Oh! a partir de frases sueltas. Primero debe normalizar observaciones:

- source: game_log, event_log, replay o user_observation.
- source_version: versión/interfaz/formato conocido, si está disponible.
- sequence: posición relativa dentro de la fuente.
- raw_text: texto original sin modificar, cuando aplique.
- event_kind: tipo normalizado o unknown.
- actor: jugador identificado, si se conoce.
- card_reference: identidad solo si está revelada o identificada de forma fiable.
- zone_from / zone_to: si están explícitas o derivadas con justificación.
- visibility: public, controller_only, owner_only, hidden o unknown.
- certainty: observed, derived, ambiguous o unknown.
- evidence: referencia al fragmento/evento que respalda la interpretación.

Este esquema es un punto de partida para discusión y pruebas, no un contrato definitivo ni una afirmación sobre los campos que Dueling Nexus expone.

## Próximo paso técnico

Obtener una muestra real de Game Log y Event Log de Dueling Nexus 3.0. Sin esa muestra no es responsable afirmar nombres de eventos, orden exacto, semántica de cada línea ni cobertura de costes, objetivos, cadenas y restricciones. La prioridad inmediata es caracterizar el formato real antes de implementar el parser.
