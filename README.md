# Yu-Gi-Oh! Legal Engine

Motor de reglas y razonamiento estratégico para Yu-Gi-Oh!

## Objetivo

Desarrollar un sistema capaz de analizar partidas de Yu-Gi-Oh! y dirigir decisiones estratégicas considerando exclusivamente acciones legales según el estado actual del duelo y las reglas oficiales.

## Principio fundamental

**El motor debe pensar a partir de las jugadas legales disponibles, no generar jugadas libremente para filtrarlas después.**

El análisis estratégico debe desarrollarse dentro del espacio de acciones legales.

## Arquitectura

El proyecto contempla los siguientes componentes:

1. **Game State:** representación del estado completo del duelo.
2. **Rules Engine:** validación de reglas y condiciones de legalidad.
3. **Legal Action Generator:** generación de acciones disponibles en el estado actual.
4. **Sequence Explorer:** exploración de secuencias de acciones legales y sus consecuencias.
5. **Strategic Evaluator:** evaluación y selección de las mejores líneas de juego.

## Integración

La primera etapa contempla el uso de Event Logs de Dueling Nexus como fuente de información sobre el desarrollo de la partida.

La compatibilidad con motores de reglas existentes deberá investigarse y validarse antes de seleccionar una implementación.

## Documentación

- [Arquitectura](docs/architecture.md)
- [Estado del duelo](docs/game-state.md)
- [Especificación del razonamiento del duelo](docs/duel-reasoning-spec.md)
- [Investigación de logs y replays de Dueling Nexus](docs/dueling-nexus-log-research.md)
- [Caso de estudio 001: Event Log real](docs/case-study-001-dueling-nexus-event-log.md)
- [Resultados de la primera prueba integral del parser](docs/case-study-001-parser-results.md)

## Estado del proyecto

Fase inicial: definición de arquitectura, modelo de estado, especificación del razonamiento y caracterización empírica de las fuentes de eventos de Dueling Nexus.

El parser textual está en fase de caracterización con muestras reales. El motor de legalidad y los componentes estratégicos todavía están pendientes de implementación.


## Parser inicial del Event Log

Se añadió un prototipo textual ejecutable y pruebas iniciales en [`prototype/`](prototype/README.md). Este parser clasifica líneas observables; todavía no reconstruye el estado completo ni valida la legalidad de jugadas.
