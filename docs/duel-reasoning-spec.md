# Especificación del razonamiento del duelo

## 1. Propósito y alcance

Este documento define cómo el sistema reconstruye una partida de Yu-Gi-Oh!, determina las decisiones legales disponibles y evalúa líneas de juego sin inventar información ni acciones.

La primera interfaz será manual: el usuario juega en Dueling Nexus y comparte los Game Logs. El sistema interpreta los eventos, mantiene una representación acumulada del duelo y recomienda la siguiente acción para que el usuario la ejecute. No se presupone automatización, acceso interno a Dueling Nexus ni conocimiento de cartas ocultas.

Esta especificación es un objetivo de diseño. No implica que el parser, el motor de reglas o la integración con un simulador ya estén implementados.

## 2. Invariantes del sistema

1. **Legalidad antes que estrategia.** Nunca generar jugadas arbitrarias para filtrarlas después. Primero se reconstruye el estado y se obtienen decisiones legales; el evaluador estratégico solo compara esas decisiones y sus sucesores.
2. **La información oculta permanece oculta.** Una carta desconocida no se convierte en una carta concreta por intuición, probabilidad o conveniencia.
3. **El estado es acumulativo.** Los efectos y restricciones que siguen vigentes no desaparecen porque su evento de activación ya no sea el último del log.
4. **Cada transición debe tener fundamento.** Un cambio de estado debe proceder de un evento observado, una regla general o la resolución de un efecto identificado. Se conserva su procedencia.
5. **No confundir ausencia de evidencia con evidencia de ausencia.** Si el log no registra un dato necesario, se marca como desconocido o incierto; no se completa silenciosamente.
6. **No recomendar pasar turno sin explorar.** Antes de recomendar finalizar una fase o turno, se enumeran y evalúan las acciones legales y ventanas pendientes relevantes.
7. **La incertidumbre se representa explícitamente.** Si no puede confirmarse la legalidad de una acción por falta de datos o por una limitación del motor, no se presenta como legal confirmada.

## 3. Modelo de información y estado

El estado debe separar cuatro clases de información:

- **Observada:** aparece explícitamente en el Game Log o fue suministrada por el usuario.
- **Derivada:** se deduce de eventos observados y reglas aplicables, con referencia a la deducción.
- **Desconocida:** no se conoce, por ejemplo la identidad de cartas en una mano rival no revelada.
- **Incierta:** hay varias interpretaciones posibles del log o no se conoce si una condición particular se cumple.

Cada dato importante debe poder incluir origen, evento que lo produjo, momento de validez y nivel de confianza. Las inferencias no deben sobrescribir datos observados.

### 3.1 Estado global

- Identificador de partida y formato/reglas asumidas, si se conocen.
- Jugador inicial, jugador activo, turno y fase/paso.
- LP y contadores relevantes.
- Estado de la cadena: eslabones, jugador que debe responder y punto del proceso.
- Ventana de juego actual y conjunto de decisiones pendientes.
- Eventos procesados y posición/cursor del log.
- Reglas o diferencias de implementación conocidas para el simulador.

### 3.2 Estado por jugador

- Mano, Deck, Extra Deck, monstruos, Magias/Trampas, Cementerio y destierro.
- Zonas disponibles, ocupadas, bloqueadas o no utilizables.
- Cartas cuya identidad es conocida y cartas cuya identidad es desconocida.
- Contadores de invocaciones y acciones, efectos usados y restricciones vigentes.

No se debe representar una carta rival boca abajo o una carta de mano no revelada como una instancia identificada. Se puede registrar su existencia, ubicación y propiedades observables sin inventar su identidad.

### 3.3 Estado por carta

Cuando sea conocido, registrar código/identidad, propietario, controlador, ubicación, posición, estado boca arriba/boca abajo, materiales, estadísticas relevantes, efectos aplicables, efectos usados y modificaciones temporales. Separar la identidad de la carta de su instancia física en el duelo: una misma carta puede cambiar de zona y estado varias veces.

### 3.4 Geometría del Campo y ubicación física

La ubicación de una carta debe modelarse en dos niveles distintos:

1. **Zona de reglas:** Mano, Deck, Extra Deck, Cementerio, Destierro, Zona de Monstruos Principal, Zona de Monstruos Extra, Zona de Magia y Trampas, Zona de Campo y otras zonas reconocidas por las reglas.
2. **Casilla física del tablero:** la posición concreta que ocupa dentro de una zona, su columna y su relación espacial con otras casillas.

Una carta en la Zona de Monstruos Principal no queda completamente localizada si no sabemos cuál de las cinco casillas ocupa. El modelo debe poder representar, como mínimo:

- Lado del tablero/controlador.
- Tipo de zona.
- Índice de casilla dentro de esa zona (por ejemplo, Zona de Monstruos Principal 1–5 o Zona de Magia y Trampas 1–5).
- Columna física del tablero, cuando corresponda.
- Si está en una Zona de Monstruos Extra y cuál.
- Posición de batalla (boca arriba/abajo, Ataque/Defensa).
- Fuente y certeza de cada coordenada.

Las columnas deben ser una coordenada espacial compartida del tablero, no un número local deducido únicamente del lado del jugador. El adaptador debe definir y probar una convención única de coordenadas para ambos lados, incluyendo cómo se reflejan las casillas desde la perspectiva de cada jugador.

**Regla de incertidumbre:** conocer que una carta fue Invocada a una Zona de Monstruos no revela cuál casilla ocupó. Si el Event Log no informa el índice, se registra la zona con slotIndex desconocido y column desconocida. No elegir una casilla libre arbitrariamente ni derivarla de la secuencia del log.

La geometría es necesaria para evaluar:
- Flechas Link y las zonas a las que apuntan.
- Efectos que afectan, niegan o bloquean una columna.
- Restricciones que impiden utilizar determinadas Zonas de Monstruos o de Magia y Trampas.
- Efectos que dependen de cartas adyacentes, alineadas o en zonas apuntadas.
- Reglas de colocación y disponibilidad de Zonas de Monstruos Extra.

Los efectos espaciales deben consultar una representación común del tablero. No se deben codificar como simples etiquetas textuales del tipo "carta en campo"; deben resolverse contra las coordenadas y la geometría de las zonas.

### 3.5 Restricciones y efectos

Mantener un registro de restricciones con fuente, condición de inicio y duración, acciones afectadas, alcance, condición de expiración y evidencia de que expiró. Indicar si la restricción está confirmada, derivada o pendiente de aclaración.

Registrar por separado efectos continuos, efectos resueltos que crean reglas temporales, efectos de reemplazo, efectos que modifican estadísticas y efectos ya utilizados. La duración debe seguir la regla del efecto; no se elimina una restricción solo porque la cadena terminó.

**Caso de validación:** después de usar la Invocación Normal de Kozmo Goodwitch, el contador de Invocación Normal queda consumido para ese turno. No se puede ofrecer una segunda Invocación Normal de Kozmo Tincan, salvo que un efecto conceda una Invocación Normal adicional o cambie esa condición. Esto no descarta por sí mismo posibles Invocaciones Especiales legales de Tincan.

## 4. Game Log como flujo de eventos

El parser convierte cada línea o registro en un evento normalizado, preservando el texto original y el orden. El log no se trata como una narración suficiente por sí sola: es evidencia para reconstruir un estado.

### 4.1 Pipeline

1. Capturar el texto o registro original sin alterarlo.
2. Identificar formato, idioma, versión y límites del fragmento.
3. Parsear eventos conocidos a una representación normalizada.
4. Asociar cartas y jugadores solo cuando la identificación esté sustentada.
5. Aplicar eventos en orden a una copia del estado.
6. Ejecutar las reglas derivadas necesarias: costes, restricciones y cambios de zona.
7. Detectar contradicciones, saltos o información faltante.
8. Confirmar el nuevo estado y registrar qué eventos lo justifican.

El procesamiento debe ser idempotente: volver a recibir un fragmento ya procesado no duplica invocaciones, costes, efectos usados ni cambios de zona. Usar identificadores o cursor de evento cuando existan; si no, diseñar una estrategia de deduplicación conservadora.

### 4.2 Tipos de evento a reconocer

Como mínimo: cambio de turno/fase/paso; activación de carta/efecto; selección y pago de costes; selección de objetivos; creación de eslabón; respuesta/encadenamiento; resolución y negación; Invocación Normal/Especial y otros tipos de invocación; cambio de control/posición; destrucción, envío, destierro, devolución, robo, búsqueda y revelación; daño/recuperación; aplicación y expiración de restricciones; fin de cadena, fase o turno.

El esquema exacto dependerá de los Game Logs reales de Dueling Nexus. No se debe asumir que todos estos eventos aparecen explícitamente. Cuando el log no los exponga, la reconstrucción deberá derivarlos solo si la regla y el contexto permiten hacerlo con seguridad.

### 4.3 Calidad y contradicciones

Cada evento debe clasificarse como reconocido, parcialmente reconocido o no reconocido. Si un evento no reconocido puede cambiar la legalidad, se detiene la recomendación afectada y se pide el fragmento o dato faltante. Mantener un registro de contradicciones en vez de escoger arbitrariamente una interpretación.

## 5. Ventanas de decisión, cadenas y efectos desencadenados

El sistema debe anticipar las ventanas de decisión que nacen de los acontecimientos, no esperar a que el log diga que el usuario decidió activar una carta.

Ante cada evento relevante, comprobar si se abre una oportunidad de respuesta o si se generan efectos desencadenados. Casos típicos:

- Activación de una carta o efecto: determinar qué respuestas pueden encadenarse.
- Invocación: comprobar efectos que se desencadenan por esa Invocación y respuestas pertinentes.
- Resolución de una cadena: comprobar efectos que se hayan convertido en desencadenables y el procedimiento para formar nuevas cadenas.
- Destrucción, envío al Cementerio, destierro, cambio de control o revelación: comprobar los efectos que correspondan.
- Cambio de fase/paso: evaluar ventanas de prioridad, respuestas y efectos aplicables.

La implementación debe modelar explícitamente:

- Spell Speed y qué velocidades pueden responder a cada eslabón.
- Condiciones de activación, costes, objetivos y requisitos de estado.
- Diferencia entre efectos obligatorios y opcionales.
- Diferencia entre condiciones When e If, incluyendo cuándo se pierde una oportunidad de activación.
- SEGOC y orden de colocación de efectos desencadenados simultáneos, respetando jugador activo/no activo y las reglas del formato.
- Negaciones, efectos que impiden activar/responder y restricciones de cadena.
- Separación entre activación, resolución y aplicación de resultados.

No asumir que todo evento que parece simultáneo produce una misma cadena ni que todo efecto desencadenado puede activarse. La elegibilidad debe calcularse en el momento de comprobación que exijan las reglas.

Las elecciones del adversario que todavía no han ocurrido no se predicen como hechos. Se representan como ramas posibles de respuesta cuando sean legales y relevantes.

## 6. Motor de legalidad y adaptador de simulador

La capa de reglas debe ofrecer conceptualmente operaciones para: cargar o restaurar un estado; aplicar un evento; identificar la ventana de decisión; enumerar acciones legales para el jugador y ventana correspondientes; aplicar una acción y obtener el estado sucesor o la siguiente solicitud de decisión; identificar efectos desencadenados pendientes; y explicar por qué una acción es legal o ilegal.

Estos nombres describen una interfaz objetivo, no funciones existentes de ocgcore.

### 6.1 Investigación de ocgcore/EDOPro

La opción investigada es el core de EDOPro (edo9300/ygopro-core) junto con sus scripts de cartas (ProjectIgnis/CardScripts). El core procesa duelos y scripts Lua; su API incluye creación de duelo, carga de cartas/scripts, procesamiento, lectura de mensajes y entrega de respuestas. Esto lo hace prometedor como motor de reglas reutilizable, pero no demuestra que ofrezca directamente una lista completa de todas las acciones legales ni un árbol de sucesores.

Se necesita un adaptador que entienda el protocolo de mensajes, responda a las solicitudes de decisión y explore alternativas mediante simulaciones o snapshots reproducibles. Antes de elegirlo, validar:

1. Que el core y los scripts cubran las cartas y mecánicas requeridas.
2. Que su comportamiento corresponda al formato/reglas de Dueling Nexus que se pretende analizar.
3. Que se pueda inicializar un duelo a partir del estado reconstruido, incluidos cartas, zonas, efectos ya usados, restricciones y conocimiento disponible.
4. Que se puedan enumerar opciones legales sin alterar el estado real, por ejemplo clonando/restaurando estados o ejecutando ramas aisladas.
5. Que las respuestas y mensajes permitan detectar correctamente ventanas, costes, objetivos y selecciones.
6. Que las diferencias entre forks no rompan scripts, datos o semántica.
7. Que las licencias AGPL-3.0-or-later de core/scripts sean compatibles con la forma prevista de uso, despliegue y distribución.

El core no debe tratarse como compatible con Dueling Nexus hasta demostrarlo con pruebas. El simulador puede usar otro fork o reglas propias; la similitud de reglas no implica compatibilidad binaria, de scripts o de protocolo.

### 6.2 Separación de responsabilidades

El parser del log reconstruye lo que ocurrió. El adaptador de reglas calcula qué puede ocurrir legalmente desde un estado. El explorador recorre alternativas. El evaluador estratégico puntúa resultados. Ninguna capa debe ocultar incertidumbre ni asumir que otra capa confirmó algo que no confirmó.

## 7. Exploración de secuencias y respuestas rivales

El explorador parte de la ventana actual y solicita acciones legales. Para cada acción:

1. Aplicar la acción en una rama aislada.
2. Procesar costes, activación, respuestas y resolución según corresponda.
3. Actualizar efectos, restricciones y contadores.
4. Detectar nuevas ventanas y efectos desencadenados.
5. Incluir respuestas legales del adversario como ramas, sin asignarle cartas ocultas concretas.
6. Continuar hasta un límite de búsqueda o un estado objetivo.

El espacio de búsqueda puede crecer mucho. Se permiten límites de profundidad, tiempo, poda y heurísticas, pero nunca deben convertir una acción ilegal en legal. Toda poda debe distinguir entre no explorado y descartado por inferioridad demostrada.

Las cartas desconocidas del adversario se modelan mediante escenarios o conjuntos de respuestas compatibles con la información pública. Las probabilidades, si se incorporan, deben estar etiquetadas como estimaciones estratégicas y nunca presentarse como conocimiento del contenido real de la mano o del Deck rival.

## 8. Evaluación estratégica

El evaluador compara únicamente estados alcanzables mediante transiciones legales. Puede considerar condición de victoria y prevención de derrota; ventaja de cartas y calidad de recursos; presencia, protección e interacción en campo; recursos gastados y conservados; capacidad de continuar el turno y responder al adversario; vulnerabilidad ante respuestas posibles; consistencia de la línea y dependencia de información desconocida.

La evaluación debe distinguir valor inmediato de valor futuro y explicar sus supuestos. No debe recomendar una línea solo porque parezca potente si no se ha comprobado su legalidad paso a paso.

## 9. Explicación de recomendaciones

Cada recomendación debe incluir:

- Acción concreta que el usuario debe ejecutar.
- Por qué está disponible en la ventana actual.
- Condiciones, costes y objetivos relevantes.
- Restricciones que se tuvieron en cuenta.
- Consecuencia esperada y siguiente ventana probable.
- Respuestas rivales relevantes como posibilidades, no certezas.
- Nivel de certeza y cualquier dato que falte.

Si no existe acción legal útil, indicar qué opciones se comprobaron y por qué no hay una línea adicional confirmada. No recomendar pasar turno sin revisar las ventanas disponibles.

## 10. Pruebas de aceptación iniciales

Las pruebas deben usar estados y logs reproducibles, con resultado esperado explícito. Casos mínimos:

1. **Invocación Normal consumida:** después de Invocar Normalmente Kozmo Goodwitch, el generador no ofrece Invocar Normalmente Kozmo Tincan en el mismo turno, salvo que un efecto conceda una invocación adicional. Debe seguir considerando por separado las Invocaciones Especiales que pudieran ser legales.
2. **Restricción persistente:** un efecto que limita las Invocaciones Especiales durante el resto del turno mantiene la restricción después de resolver su cadena.
3. **Efecto opcional por Invocación:** después de una Invocación, se comprueba la ventana de efectos desencadenados aplicables antes de continuar.
4. **Cadena rival:** al observar una activación del adversario, se calculan las respuestas compatibles con Spell Speed y las restricciones actuales.
5. **SEGOC:** dos o más efectos desencadenados simultáneamente se ordenan conforme a las reglas aplicables, sin perder efectos opcionales elegibles.
6. **When/If:** se comprueba si una condición When perdió el momento de activación y se distingue de una condición If.
7. **Carta oculta:** una carta rival no revelada permanece desconocida y no se le atribuye un efecto concreto.
8. **Log incompleto:** si falta un evento que afecta la legalidad, el sistema marca el estado como incierto y no ofrece una recomendación no verificada.
9. **Idempotencia:** procesar dos veces el mismo fragmento no duplica eventos ni contadores.
10. **Fin de turno:** antes de recomendar finalizar el turno, el sistema comprueba las acciones y ventanas legales pendientes.

Una prueba se considera aprobada solo si el estado resultante, las acciones legales y las razones de aceptación/rechazo coinciden con el resultado esperado.

## 11. Orden recomendado de implementación

1. Reunir Game Logs reales de Dueling Nexus y documentar su formato con ejemplos.
2. Definir el esquema normalizado de eventos y el modelo de estado con procedencia.
3. Implementar parser incremental, deduplicación y detección de incertidumbre.
4. Construir pruebas de aceptación para restricciones y contadores básicos.
5. Evaluar ocgcore con casos controlados y documentar el protocolo de decisiones.
6. Implementar el adaptador y la enumeración de opciones legales.
7. Modelar cadenas, ventanas, SEGOC y efectos desencadenados.
8. Implementar exploración de ramas y respuestas posibles.
9. Añadir evaluación estratégica y explicaciones.
10. Validar contra duelos reales y registrar divergencias frente a Dueling Nexus.

## 12. Riesgos y preguntas abiertas

- ¿Qué estructura exacta tienen los Game Logs disponibles y qué eventos omiten?
- ¿Dueling Nexus 3.0 usa un core propio, un fork conocido u otra implementación?
- ¿Qué formato de reglas se usará (TCG, OCG, Master Duel u otro conjunto definido)?
- ¿Cómo se inicializa un estado intermedio fiel en ocgcore?
- ¿Qué mecanismo permite explorar respuestas alternativas sin contaminar el estado de otra rama?
- ¿Qué diferencias de scripts, bases de datos y rulings existen entre simuladores?
- ¿Qué despliegue browser/cloud es viable y qué obligaciones de licencia aplican?

Estas preguntas deben resolverse mediante inspección de fuentes, experimentos y pruebas; no mediante suposiciones.

---

**Estado:** especificación de diseño. Los componentes descritos todavía requieren investigación, implementación y validación empírica.
