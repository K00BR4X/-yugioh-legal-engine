# Game State — Estado del Duelo

## 1. Objetivo

Definir una representación estructurada del estado actual del duelo de Yu-Gi-Oh!, que permita determinar qué acciones son legales en un momento específico.

El motor no debe analizar jugadas sin conocer primero el estado del duelo.

## 2. Información general del duelo

- Jugador activo.
- Turno actual.
- Número de turno.
- Fase actual.
- Subfase o paso actual.
- Prioridad y ventanas de respuesta.
- Estado de la cadena.

## 3. Estado de cada jugador

- LP actuales.
- Mano.
- Monstruos en el campo.
- Magias y trampas en el campo.
- Cementerio.
- Destierro.
- Deck.
- Extra Deck.
- Zonas disponibles y ocupadas.
- Información conocida y desconocida.

## 4. Estado de las cartas

Cada carta debe registrar, cuando corresponda:

- Identificador de carta.
- Controlador y propietario.
- Ubicación actual.
- Posición de batalla.
- Estado boca arriba o boca abajo.
- Nivel, tipo, atributo y estadísticas.
- Materiales asociados.
- Efectos activos.
- Efectos utilizados.
- Restricciones aplicadas.
- Estado de invocación.
- Modificaciones temporales.

## 5. Contadores de acciones y restricciones

El motor debe registrar las limitaciones que afectan las acciones legales.

Ejemplos:

- Invocación Normal ya utilizada.
- Invocaciones adicionales disponibles.
- Efectos de una vez por turno ya utilizados.
- Restricciones de invocación.
- Restricciones de activación.
- Restricciones de tipo, atributo o arquetipo.
- Efectos que impiden atacar o realizar determinadas acciones.

Estas restricciones deben actualizarse conforme se ejecutan y resuelven las acciones.

## 6. Cadena y ventanas de respuesta

El estado debe permitir representar:

- Eslabones de cadena.
- Carta o efecto activado.
- Costes pagados.
- Objetivos seleccionados.
- Velocidad de hechizo.
- Respuestas legales disponibles.
- Resolución de la cadena.
- Cambios producidos por cada resolución.

## 7. Información oculta

El motor debe distinguir entre:

- Información conocida.
- Información inferida.
- Información desconocida.

No debe tratar cartas ocultas como si conociera su identidad o sus efectos específicos.

## 8. Actualización del estado

Cada acción legal ejecutada debe producir una transición de estado.

El proceso será:

1. Identificar el estado actual.
2. Generar las acciones legales disponibles.
3. Ejecutar una acción.
4. Aplicar sus costes y consecuencias.
5. Resolver los efectos correspondientes.
6. Actualizar el estado.
7. Volver a generar las acciones legales.

## 9. Regla fundamental

El estado del duelo es la fuente de verdad para el motor de legalidad.

Ninguna acción debe incorporarse al análisis estratégico si no puede justificarse como legal desde el estado actual y las reglas aplicables.
