# Caso de estudio 001: Game Log real de Dueling Nexus

## Procedencia

Muestra aportada por el usuario desde una partida real. Se conserva como evidencia textual de una partida, no como especificación universal del formato.

- Jugador observado: K0BR4X.
- Rival: Shiloh.
- Resultado: victoria de Shiloh.
- Duración observada: cinco turnos iniciados; la partida termina durante el turno 5 de Shiloh.
- Fuente: Game Log copiado por el usuario.
- Versión exacta del cliente, banlist y formato: no indicados.

## Qué demuestra esta muestra

1. El Game Log expone eventos de robo, activación, encadenamiento, movimiento entre zonas, Invocación, objetivos, negaciones, daño y fin de duelo.
2. El registro puede ocultar identidades con el marcador `[A card]` o con descripciones genéricas como `A card was drawn from the Deck`.
3. Algunas identidades se revelan explícitamente sin que eso implique que todas las cartas de una zona oculta sean conocidas.
4. El texto muestra el número de Cadena en líneas de encadenamiento, pero el número vuelve a `chain 1` en ventanas posteriores. Por tanto, ese número no es un identificador global de evento ni de duelo.
5. El registro no proporciona en esta muestra un volcado completo del estado de campo, mano, Cementerio, destierro, Deck o Extra Deck después de cada evento.
6. Las líneas de objetivo, negación y selección de efecto aportan información útil, pero no bastan por sí solas para reconstruir todos los parámetros y condiciones de cada efecto.

## Inventario de observaciones por turno

### Inicio y turno 1 de Shiloh

- Se registra el robo inicial de cinco cartas de Shiloh, pero no se revelan sus identidades.
- Shiloh coloca dos cartas desde la mano; ambas permanecen desconocidas.
- Termina su turno sin que esta muestra registre otras acciones.

**Estado reconstruible:** sabemos que hay dos cartas colocadas por Shiloh, pero no sus nombres, tipo, posición exacta ni si son monstruos o cartas Mágicas/Trampa. No asignar identidades.

### Turno 2 de K0BR4X

- Mano inicial revelada por el log: Ghost Ogre & Snow Rabbit x2, Raigeki, Kozmo Sliprider y Kozmotown.
- Se registra el robo de Call of the Haunted.
- Maxx "C" del rival se encadena desde la mano y se envía al Cementerio.
- Kozmotown se activa desde la mano y aparecen dos líneas de encadenamiento desde la Zona de Magia y Trampas, ambas etiquetadas chain 1.
- Kozmo Sliprider se revela desde la mano, vuelve al Deck y después se registra un robo de Kozmo Sliprider.
- Call of the Haunted se coloca desde la mano.

**Ambigüedad importante:** las dos líneas de Kozmotown no deben convertirse automáticamente en dos activaciones independientes. El texto disponible no basta para determinar si representan dos mensajes del mismo proceso, una activación más una operación, o dos ventanas distintas. Hace falta contrastarlo con Event Log/replay o con una muestra controlada.

### Turno 3 de Shiloh

- Shiloh roba una carta sin revelar su identidad.
- Invoca Aluber the Jester of Despia desde la mano.
- Aluber activa un efecto desde el campo; Ghost Ogre se encadena desde la mano y se envía al Cementerio.
- Aluber termina en el Cementerio; después se registra una carta desconocida añadida desde el Deck a la mano.
- Branded Fusion se revela y activa desde la mano.
- Fallen of Albaz y The Bystial Lubellion se revelan desde el Deck y se envían al Cementerio; Albion the Branded Dragon es Invocado desde el Extra Deck.
- Albion activa efecto y se muestran dos objetivos: Fallen of Albaz y Aluber.
- Ambos objetivos se destierran; Lubellion the Searing Dragon es Invocado desde el Extra Deck.
- Lubellion activa efecto; Blazing Cartesia, the Virtuous se envía desde la mano al Cementerio como parte de la secuencia registrada.
- Se muestran como objetivos Fallen of Albaz y Lubellion the Searing Dragon; Lubellion vuelve al Extra Deck y Fallen of Albaz vuelve del destierro al Deck.
- Mirrorjade the Iceblade Dragon es Invocado desde el Extra Deck.
- Albion the Branded Dragon va del campo al Cementerio; The Bystial Lubellion es Invocado desde el Cementerio y activa un efecto.
- Branded Lost se activa desde el Deck.
- En Battle Phase, The Bystial Lubellion y Mirrorjade infligen daño directo de 2500 y 3000 LP.
- Shiloh coloca una carta desde la mano.
- En End Phase, Blazing Cartesia activa desde el Cementerio y vuelve a la mano.
- Albion the Branded Dragon activa desde el Cementerio; se selecciona la opción Set y una carta desconocida se coloca desde el Deck. Después se revela Brightest, Blazing, Branded King.

**Precaución:** la secuencia muestra acontecimientos y movimientos, pero no expone de forma exhaustiva costes, condiciones de activación, restricciones temporales ni todas las resoluciones intermedias. El motor de reglas debe validar esos detalles; no deducirlos únicamente del orden textual.

### Turno 4 de K0BR4X

- K0BR4X roba Kozmo Lightsword.
- Activa Raigeki desde la mano.
- Brightest, Blazing, Branded King cambia a posición boca arriba y se encadena como chain 2; selecciona Mirrorjade y niega Raigeki.
- Raigeki y Brightest, Blazing, Branded King van al Cementerio.
- Ghost Ogre & Snow Rabbit es Invocado desde la mano.
- En End Phase, Mirrorjade activa; Albion the Branded Dragon es enviado desde el Extra Deck al Cementerio y Ghost Ogre es seleccionado y desterrado.
- Albion activa desde el Cementerio; se selecciona Set y una carta desconocida se coloca desde el Deck. Después se revela Branded Retribution.

**Observación:** este turno es una buena prueba para el seguimiento de una activación negada, el movimiento de la carta que niega, la activación posterior de Mirrorjade y los efectos en End Phase. No asumir que una carta que cambia a boca arriba fue activada como efecto si el log no lo especifica; conservar el evento observado y consultar las reglas/scripts para la interpretación.

### Turno 5 de Shiloh

- Shiloh roba una carta sin revelar identidad.
- Invoca Blazing Cartesia desde la mano y activa su efecto.
- Tri-Brigade Mercourier se revela desde la mano; se muestra como objetivo a Cartesia y Mercourier se envía al Cementerio.
- Cartesia va al Cementerio y Granguignol the Dusk Dragon es Invocado desde el Extra Deck.
- Granguignol activa; Branded Lost se encadena.
- Una carta desconocida se añade desde el Deck a la mano; Albion the Shrouded Dragon se revela desde la mano y se baraja la mano.
- Titaniklad the Ash Dragon se envía desde el Extra Deck al Cementerio.
- Albion the Shrouded Dragon activa desde la mano; Branded in High Spirits se envía desde el Deck al Cementerio.
- Se registra una carta que vuelve de la mano al Deck y un robo genérico.
- Shiloh ataca directamente con The Bystial Lubellion e inflige 2500 LP.
- El duelo termina con victoria de Shiloh.

## Requisitos concretos que este caso añade al parser

### A. Distinguir identidad conocida de carta anónima

No usar un único valor nulo que confunda:
- carta conocida por nombre;
- carta revelada temporalmente;
- carta cuya identidad se desconoce;
- carta cuyo movimiento se conoce pero identidad no;
- texto ambiguo que no permite saber si se trata de la misma carta de otro evento.

La identidad revelada debe incorporarse al conocimiento del jugador solo en el alcance que corresponda. Una carta revelada desde el Deck y posteriormente movida puede ser conocida aunque su zona vuelva a ser oculta; no inferir que todas las cartas del Deck quedan conocidas.

### B. No tratar el número de Cadena como ID global

Cada ventana/cadena necesita su propia identidad interna. El texto `chain 1` reaparece en distintos momentos del duelo. La numeración visible debe almacenarse como dato local, junto con un identificador de ventana asignado por el parser.

### C. Registrar eventos y movimientos por separado

Una línea puede describir una acción (activar, Invocar, atacar), otra un movimiento de zona (enviar, desterrar, devolver, barajar) y otra información auxiliar (objetivo, carta revelada, opción seleccionada). El modelo debe permitir relacionarlos sin colapsarlos en un solo evento indiferenciado.

### D. Conservar la incertidumbre

Cuando el texto no permite resolver si dos líneas son parte de una misma acción, el parser debe marcar la relación como ambigua y pedir más evidencia o apoyarse en el motor/replay. No fabricar una explicación para que el estado parezca completo.

### E. Reconstruir restricciones desde efectos resueltos

Esta muestra no contiene una restricción de invocación explícita suficiente para probar el seguimiento de locks. Por ello, no se debe marcar este caso como prueba superada de restricciones persistentes. Se necesita un duelo controlado con un efecto que imponga una restricción durante el resto del turno.

## Casos de prueba derivados

- [ ] Mantener dos copias de Ghost Ogre en la mano inicial y retirar solo la copia que se activa.
- [ ] Mantener como desconocidas las dos cartas colocadas por Shiloh en turno 1.
- [ ] Registrar Maxx "C" desde mano a Cementerio sin inventar el evento que provocó su activación si el log no lo expresa.
- [ ] No duplicar la activación de Kozmotown por la repetición textual sin aclarar la semántica.
- [ ] Registrar la identidad de cartas reveladas y distinguirla de las cartas anónimas.
- [ ] Crear ventanas de Cadena independientes aunque cada una reinicie la numeración visible.
- [ ] Asociar objetivos y negaciones a la ventana/carta correctas.
- [ ] Registrar daño de batalla y ataques directos.
- [ ] Mantener el resultado final del duelo.
- [ ] Marcar como incompleto cualquier estado que no pueda reconstruirse por falta de información.

## Qué falta para convertirlo en una prueba de integración

1. Event Log de la misma partida, si Dueling Nexus lo ofrece por separado.
2. Replay de la partida o una segunda captura del mismo duelo.
3. Formato/banlist y versión del cliente.
4. Una muestra controlada que incluya una restricción persistente de Invocación y una ventana de efectos desencadenados simultáneos.

**Conclusión:** esta muestra es suficiente para comenzar un parser textual incremental y diseñar pruebas de regresión de eventos observables. No es suficiente para certificar un estado completo ni legalidad exhaustiva. La legalidad debe seguir siendo responsabilidad del motor de reglas y de la reconstrucción del estado, con incertidumbre explícita cuando el log no alcance.
