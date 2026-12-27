
# Arquitectura del motor Yu-Gi-Oh!

## 1. Objetivo

Desarrollar un motor de reglas y razonamiento estratégico para Yu-Gi-Oh! que permita analizar partidas y recomendar únicamente acciones legales conforme al estado real del duelo.

El motor debe funcionar como una capa de validación y planificación entre el estado de la partida y el razonamiento estratégico.

## 2. Principio fundamental

El sistema no debe generar jugadas libremente para después comprobar cuáles son legales.

Debe construir primero el conjunto de acciones legales disponibles y realizar su análisis estratégico exclusivamente dentro de ese conjunto.

Toda secuencia recomendada debe poder construirse mediante acciones legales desde el estado actual del duelo.

## 3. Arquitectura general

El sistema estará organizado en cinco componentes principales:

### 3.1. Estado del duelo (Game State)

Representa la situación completa de la partida:

- Turno y jugador activo.
- Fase y subfase.
- Campo de ambos jugadores.
- Mano, Deck y Extra Deck.
- Cementerio y cartas desterradas.
- Zonas disponibles y ocupadas.
- Invocación Normal disponible o utilizada.
- Efectos activados y restricciones vigentes.
- Cadenas pendientes y ventanas de respuesta.
- Información conocida y desconocida.

El estado debe actualizarse después de cada acción y resolución.

### 3.2. Motor de reglas (Rules Engine)

Determina qué acciones están permitidas en el estado actual.

Debe contemplar:

- Condiciones de invocación.
- Costes y requisitos de activación.
- Objetivos válidos.
- Restricciones de efectos.
- Límites de una vez por turno.
- Velocidades de efectos.
- Reglas de cadenas y resolución.
- Reglas generales del juego.

Se priorizará investigar la reutilización de un motor de reglas existente, como EDOPro/ocgcore, verificando su compatibilidad con las reglas y el entorno de Dueling Nexus.

### 3.3. Generador de acciones legales

A partir del estado del duelo y del motor de reglas, genera las acciones que pueden ejecutarse legalmente.

No debe incluir acciones imposibles ni ignorar restricciones vigentes.

### 3.4. Explorador de secuencias

Explora las posibles secuencias de acciones legales.

Después de cada acción:

1. Actualiza el estado.
2. Resuelve los efectos correspondientes.
3. Comprueba nuevas acciones legales.
4. Considera las respuestas del adversario.
5. Continúa explorando las alternativas posibles.

### 3.5. Evaluador estratégico

Compara las secuencias legales y selecciona las más convenientes según:

- Ventaja de cartas.
- Presencia en campo.
- Recursos disponibles.
- Interacción y capacidad de respuesta.
- Riesgos y vulnerabilidad.
- Condiciones de victoria.
- Posibles respuestas del adversario.

## 4. Información oculta

El motor debe diferenciar entre información conocida, desconocida e inferida.

No debe asumir que conoce cartas ocultas del adversario.

Cuando una decisión dependa de información desconocida, debe considerar distintos escenarios posibles.

## 5. Integración con Dueling Nexus

En la primera etapa, el usuario ejecutará manualmente las acciones en Dueling Nexus y proporcionará los Game Logs.

El sistema interpretará esos registros para actualizar el estado del duelo y generar recomendaciones.

No se presupone que exista integración automática con Dueling Nexus.

## 6. Principio de validación

Ninguna recomendación debe presentarse como ejecutable si no puede justificarse mediante el motor de legalidad.

Si falta información para determinar la legalidad, el sistema debe indicarlo en lugar de inventar un estado o asumir condiciones.

## 7. Desarrollo por etapas

1. Definición del modelo de estado.
2. Implementación de reglas básicas.
3. Generación de acciones legales.
4. Gestión de cadenas y resolución de efectos.
5. Exploración de secuencias.
6. Evaluación estratégica.
7. Integración con los Game Logs de Dueling Nexus.
8. Pruebas de validación con duelos reales.

