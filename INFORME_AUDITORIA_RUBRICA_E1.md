# Informe de auditoría de la rúbrica de la entrega 1

**Grupo:** M12-04  
**Fecha de revisión:** 11 de diciembre de 2026  
**Base examinada:** rama `main`, commit `da5e3fd`; después se verificaron los cambios implementados durante esta sesión.  
**Documento de referencia:** `Calificacion_E1_M12-04.pdf`

## 1. Conclusión ejecutiva

**Los defectos concretos señalados en la rúbrica están corregidos o reciben el tratamiento permitido por R5.** La puntuación siguiente es una estimación técnica del código y de las cargas documentadas, no una calificación oficial:

- **CV:** la carga aislada verificó CV1–CV4 y la recuperación de coordenadas de CV6. La reparación del WKT se informa ahora en naranja aunque la entidad se rechace porque Selenium devuelve `CP=N/D`; no se inserta sin el CP obligatorio de R5. El duplicado ahora se informa en su categoría propia.
- **CAN:** la carga aislada verificó que se reparan Viñátigos y ASMITE, que se rechaza el registro sin denominación y que no se cargan dos veces los duplicados. Padisbalta y Senegaleses se rechazaron porque el geocodificador no devolvió CP; el código no puede garantizar esos datos externos.
- **CAT:** en una ejecución aislada con Gemini, clasificó los 11 registros preparados; insertó 9 entidades, rechazó 1 sin nombre y separó 2 duplicados. Quepo se guardó con CP `08012`, coordenadas GPS de Barcelona y ámbito clasificado por Gemini. También pasan las pruebas unitarias de CP.
- **Informe de reparaciones:** los tres extractores actuales tienen salida de reparaciones/modificaciones; esto corrige la carencia G13 descrita en el PDF.
- **Base de datos:** se añadieron `fuente` e `id_origen` al modelo y a los tres extractores. La comprobación de la base aislada encontró esos campos en todas las entidades insertadas.

La calificación del PDF (**8,35**) corresponde a los informes y volcados entregados entonces. No es una reevaluación oficial del código actual.

## 2. Alcance y método

Se contrastaron los criterios de la rúbrica del PDF con los extractores, los modelos y los datasets disponibles. Las importaciones se ejecutaron únicamente contra una base MongoDB local aislada (`proyecto_iei_audit_20261211`), con el servidor de wrappers local.

Validaciones realizadas:

- `npm run build`: **correcto**.
- `npm test`: **7 pruebas correctas**, incluida la recuperación de WKT que se informa como reparación aunque el registro se rechace por CP ausente.
- Prueba directa de Selenium: **correcta**; obtuvo CP `35250` y coordenadas para la dirección de prueba tras el cambio de espera del mapa.
- CV: 12 filas; 8 insertadas, 2 rechazadas por CP no obtenido y 2 duplicados. Se observaron 2 reparaciones y conteos reconciliados.
- CAN: 12 filas; 7 insertadas, 3 rechazadas (dos sin CP y una sin denominación) y 2 duplicados. Se observaron 2 reparaciones y conteos reconciliados.
- CAT con fallback local (ejecución anterior): 3 insertadas, 8 rechazadas y 1 duplicado; no representó el flujo normal.
- CAT con Gemini: **11/11 registros clasificados por Gemini**, 9 entidades insertadas, 1 rechazada por nombre vacío y 2 duplicados. Quepo se insertó con CP `08012`; se verificó en la base aislada que conserva su ámbito y `id_origen`. La base aislada se eliminó al terminar.
- Se consultó el conjunto de datos de prueba, pero las respuestas de CP/coordenadas pueden variar entre ejecuciones.

Estados usados:

- **Cumple en código:** existe una ruta de código que aplica la regla.
- **Condicionado:** la regla se aplica, pero el resultado depende de un servicio o dato externo que no se volvió a probar.
- **No cumple:** el código actual no implementa el tratamiento esperado.

## 3. Revisión criterio por criterio

### 3.1 Comunitat Valenciana (CV)

| Criterio | Estado actual | Evidencia y análisis |
|---|---|---|
| **CV1 — Accem duplicado** | **Cumple y verificado** | La segunda copia no se inserta y ahora se registra en `duplicados`, no en `rechazados` ([control](src/extractors/extractorCV.ts#L207)). |
| **CV2 — Ballesol duplicado** | **Cumple y verificado** | Se aplica el mismo control; la carga real aislada terminó con dos duplicados correctamente identificados ([control](src/extractors/extractorCV.ts#L207)). |
| **CV3 — coma decimal de `y_25830`** | **Cumple** | El parser cambia la coma decimal por punto, convierte el valor y añade una reparación que se imprime en el informe. Para el valor del dataset (`4333847,00`), el resultado numérico es `4333847` ([parseo](src/extractors/extractorCV.ts#L99), [informe](src/extractors/extractorCV.ts#L89)). |
| **CV4 — provincia de Dénia** | **Condicionado, lógica corregida** | La provincia se corrige usando el prefijo del CP obtenido por geocodificación. El prefijo `03` se asigna a Alicante y la reparación se informa. La solución depende de que el CP GPS sea correcto; no es una validación independiente mediante el código INE del municipio ([corrección](src/extractors/extractorCV.ts#L157)). |
| **CV5 — coordenadas fuera de rango de Donya Rosa** | **Condicionado; rechazo permitido** | Si la geocodificación inversa no devuelve un CP válido de la Comunitat Valenciana, el registro se rechaza. Esto cumple la alternativa admitida por la rúbrica. La proyección UTM solo comprueba que las coordenadas transformadas estén dentro de los límites geográficos globales; no comprueba por sí misma que estén en la Comunitat Valenciana ([validación UTM y CP](src/extractors/extractorCV.ts#L99)). |
| **CV6 — `y_25830` ausente en Ciudad de la Esperanza** | **Coordenada reparada e informada; rechazo final válido por R5** | El parser recupera la coordenada UTM faltante del `WKT` y el extractor la informa en naranja incluso si el CP no se obtiene ([parser e informe](src/extractors/extractorCV.ts#L110)). En la carga real, obtuvo latitud `39.448312` y longitud `-0.499244`, pero el GPS devolvió `CP=N/D`; después del apartado de reparaciones, el registro queda informado como rechazado por falta del CP obligatorio. El CSV contiene `POINT (715185 4369513)` y deja vacía `y_25830` ([fila de origen](src/public/fuentes_de_datos/entidades_CV.csv#L11)). |
| **G13 — informe de reparados** | **Cumple ahora** | CV conserva reparaciones por registro y las imprime al terminar, incluida la normalización de coordenadas y la corrección provincial ([salida](src/extractors/extractorCV.ts#L89)). |

**Veredicto CV:** la prueba real reparó las coordenadas CV6 pero no lo insertó porque no se obtuvo CP. La reparación queda ahora informada en naranja y, debajo, el rechazo por CP ausente. Esto cumple R5: no se carga un registro con un criterio obligatorio vacío. CV5 también fue rechazado por CP vacío; Dénia se insertó con provincia Alicante y los dos duplicados quedaron claramente separados.

### 3.2 Canarias (CAN)

| Criterio | Estado actual | Evidencia y análisis |
|---|---|---|
| **CAN1 — Vida Con Salud duplicado** | **Cumple en código** | Se genera una clave por número de registro y se mantiene un conjunto de registros ya insertados. Una copia posterior no vuelve a insertarse y se registra como duplicado ([clave](src/extractors/extractorCAN.ts#L393), [seguimiento](src/extractors/extractorCAN.ts#L420)). |
| **CAN2 — AFAMCA duplicado** | **Cumple en código** | Usa el mismo mecanismo que CAN1 ([detección](src/extractors/extractorCAN.ts#L435)). |
| **CAN3 — registro sin denominación** | **Cumple** | El nombre es obligatorio durante la preparación del registro; si falta, se rechaza antes de geolocalizar o guardar ([validación](src/extractors/extractorCAN.ts#L84), [preparación](src/extractors/extractorCAN.ts#L251)). |
| **CAN4 — provincia `99` / “Desconocida” de Viñátigos** | **Cumple en código, sujeto a datos de isla/GPS** | La provincia puede inferirse de la isla (por ejemplo, Tenerife → Santa Cruz de Tenerife) y se crea una modificación cuando el valor de origen no concuerda ([inferencia](src/extractors/extractorCAN.ts#L229), [reparación y validación de CP](src/extractors/extractorCAN.ts#L273)). Si no se consigue un CP canario válido, se rechaza de acuerdo con R5. |
| **CAN5 — provincia `_U` de Senegaleses Diapo** | **Cumple en código, sujeto a datos de isla/GPS** | `_U` no se acepta como provincia; el código intenta determinarla con la isla, códigos disponibles o CP GPS. La reparación se añade al resumen y al informe ([inferencia](src/extractors/extractorCAN.ts#L229), [informe](src/extractors/extractorCAN.ts#L447)). |
| **CAN6 — código municipal de Las Palmas en S.C. de Tenerife** | **Cumple en código** | Si el prefijo del código municipal contradice la provincia obtenida, el código se ignora y la incidencia se registra como modificación. La localidad nominal se conserva ([detección e incidencia](src/extractors/extractorCAN.ts#L310)). |
| **G8 — valores `_U`** | **Cumple para los campos opcionales revisados** | El helper que copia texto opcional devuelve `undefined` para `_U`, por lo que no se guarda como valor literal en teléfono/web/complemento/subárea opcionales ([helper](src/extractors/extractorCAN.ts#L100)). |
| **G13 — apartado de reparados** | **Cumple ahora** | CAN cuenta e imprime por separado reparaciones, rechazos y duplicados ([salida](src/extractors/extractorCAN.ts#L467)). |

#### Límites de CAN

La provincia se contrasta con el CP GPS, y el modelo rechaza CP/coordenadas vacíos o mal formados. Aun así, el extractor no demuestra por sí solo que el punto GPS corresponda a la dirección exacta: esa parte depende del servicio. Viñátigos y Padisbalta pueden rechazarse por no obtener un CP/coordenadas válidos, tal como permite R5; no se puede asegurar de antemano que el servicio responda igual en cada ejecución.

**Veredicto CAN:** la ejecución confirmó reparación de CAN4/CAN6, rechazo correcto de CAN3 y deduplicación CAN1/CAN2. CAN5 no llegó a ser reparado: su geocodificación no produjo CP y el registro se rechazó por R5. Una de las búsquedas dio un error transitorio al localizar el mapa, pero el reintento tuvo éxito; se añadió una espera explícita para reducir esa condición de carrera.

### 3.3 Cataluña (CAT)

| Criterio | Estado actual | Evidencia y análisis |
|---|---|---|
| **CAT1 — duplicado 266** | **Cumple y verificado** | Se comparan claves normalizadas de registro y de nombre+municipio. La repetición de Fundació Servei Gironí de Pedagogia Social se informó como duplicado y no se insertó por segunda vez ([claves](src/extractors/extractorCat.ts#L220), [detección](src/extractors/extractorCat.ts#L522)). |
| **CAT2 — duplicado 264 AMAZAN** | **Cumple y verificado** | La repetición de AMAZAN se informó como duplicado y no se insertó por segunda vez ([seguimiento](src/extractors/extractorCat.ts#L551)). |
| **CAT3 — registro 612 sin nombre** | **Cumple** | Se rechaza al preparar los registros antes de geocodificar ([validación](src/extractors/extractorCat.ts#L205)). |
| **CAT4 — CP `8006`** | **Cumple y verificado** | El CP de Matres Mundi se normalizó a `08006` durante la carga real; la normalización queda registrada como reparación ([normalización](src/extractors/extractorCat.ts#L153), [registro de reparaciones](src/extractors/extractorCat.ts#L557)). |
| **CAT5 — CP inválido `99033` de ADESOX** | **Cumple y verificado en esta ejecución** | Se descartó `99033`, se probó `08033` como CP de Barcelona y el GPS devolvió `08033`; la entidad se insertó con ese CP ([candidato](src/extractors/extractorCat.ts#L338), [validación](src/extractors/extractorCat.ts#L316)). |
| **CAT6 — CP Girona `17012` para Barcelona/Quepo** | **Cumple y verificado de extremo a extremo en esta ejecución** | Se descartó el CP de Girona, el GPS devolvió `08012` para la dirección de Barcelona y Quepo se insertó con ese CP y coordenadas `41.400619, 2.162443`. Gemini clasificó la entidad como `CULTURA_Y_DESARROLLO_COMUNITARIO`. También pasan las pruebas automatizadas de CP (`08226` rechazado y `08012` aceptado) ([validación](src/extractors/extractorCat.ts#L316), [pruebas](tests/extractorCat.test.ts)). |
| **G13 — informe de modificaciones** | **Cumple ahora** | CAT informa modificaciones, rechazos y duplicados por separado ([resumen y salida](src/extractors/extractorCat.ts#L569)). |

#### Límites de CAT6 y de geocodificación

La ejecución real de Quepo obtuvo el CP `08012` y coordenadas de Barcelona, por lo que el caso de la rúbrica quedó validado de extremo a extremo. La regla contrasta el CP devuelto con el prefijo provincial esperado, pero no compara geometrías ni verifica directamente la dirección encontrada. El scraper devuelve también `direccion_encontrada` ([scraper](src/robot/seleniumScraper.ts#L8)), pero el extractor CAT no la utiliza para decidir si la localidad geocodificada coincide; no debe generalizarse el resultado de Quepo como garantía de geocodificación exacta para cualquier dirección.

Además, `obtenerCoordenadas` convierte errores del scraper en `undefined`; esto permite continuar con alternativas o rechazar por R5, aunque puede perder detalle útil para diagnosticar fallos de Selenium.

**Veredicto CAT:** CAT6 se ejecutó ahora de extremo a extremo con Gemini y el GPS: Quepo fue clasificada e insertada con CP y coordenadas de Barcelona. CAT1–CAT5 también tuvieron resultados observables en esta carga; los servicios externos pueden variar en ejecuciones posteriores.

## 4. Criterios comunes y diseño de base de datos

| Criterio | Estado actual | Observación |
|---|---|---|
| **R5 — CP, localidad, provincia, ámbito y coordenadas obligatorios** | **En general, sí** | El modelo exige CP, ámbito, latitud, longitud y referencia a localidad. Los extractores rechazan CP/geocodificación no válidos; las provincias y localidades se crean antes de guardar la entidad y tienen nombre obligatorio. En CV6, la coordenada del WKT sí se recupera, pero el registro se rechaza correctamente cuando el GPS no devuelve el CP obligatorio. |
| **G5 — no cargar duplicados** | **Cumple en la ejecución aislada** | Los extractores no insertaron las copias del dataset de prueba; CV ahora informa sus duplicados en una categoría propia. |
| **G13 — informar reparaciones** | **Cumple actualmente** | Los tres extractores generan y muestran modificaciones/reparaciones. Esto es posterior al informe evaluado, que observó ausencia del apartado en CV y CAN. |
| **BD1 — Provincia y Localidad separadas con referencias** | **Cumple** | `Localidad` referencia `Provincia` y `Entidad` referencia `Localidad`. |
| **BD2 — claves** | **Cumple** | Mongoose proporciona `_id`; además hay códigos internos ObjectId para las entidades/localidades/provincias. |
| **BD3 — CP como texto** | **Cumple** | `codigo_postal` es `String` y se valida con cinco dígitos, preservando ceros iniciales. |
| **BD4 — trazabilidad del origen** | **Añadido y verificado en la carga aislada** | `Entidad` tiene ahora `fuente` e `id_origen`, y CV/CAN/CAT escriben esos datos. La consulta de la base de prueba encontró 8 documentos `CV`, 7 `CAN` y 3 `CAT`, todos con `id_origen`. |
| **BD5 — tipos** | **Cumple** | Coordenadas son `Number`, CP es texto y las relaciones usan ObjectId. |
| **BD6 — unicidad de entidades** | **Cumple en cargas secuenciales; limitado ante concurrencia** | Los extractores consultan `{nombre, localidad}` antes de crear y la carga secuencial evita duplicados. El modelo no define un índice compuesto único, por lo que dos inserciones concurrentes aún podrían competir. |
| **BD7 — relaciones 1:N** | **Cumple** | La relación va en un solo sentido: Entidad → Localidad → Provincia. |

El modelo requiere que los documentos nuevos incluyan `fuente`; los documentos antiguos no se migraron ni se modificaron. Se evitó añadir un índice único a una base existente sin revisar primero posibles duplicados: los extractores sí hacen comprobación de existencia, pero esa comprobación no es atómica ante cargas concurrentes.

## 5. Cambios observables respecto a la evaluación del PDF

El PDF dejó estas observaciones principales:

- **CV:** CV4 provincia incorrecta, CV6 sin recuperación del dato WKT, CV3 reparado sin informar y falta de apartado de reparaciones.
- **CAN:** Senegaleses rechazado pese a ser reparable, CAN6 no informado y falta de apartado de reparaciones.
- **CAT:** Quepo guardado con CP/coordenadas de Terrassa.

En el código actual y en las pruebas ejecutadas se abordan CV4, CV3/G13, duplicados CV, coordenadas CV6 desde WKT, CAN4/CAN6/G13 y la validación específica CAT6. La ejecución real de CV6 muestra que recuperar la coordenada no basta si el geocodificador no devuelve CP; el rechazo por R5 es correcto. CAT6 sí se validó ahora de extremo a extremo con Gemini y una respuesta real del geocodificador. La salida de CP/coordenadas varía entre respuestas externas.

## 6. Recomendaciones prioritarias

1. **Resolver los CP ausentes de CAN/CV con una fuente verificable** si se desea insertar esos registros; no rellenarlos por conjetura. Rechazarlos si no se obtiene un criterio obligatorio sigue cumpliendo R5.
2. **Decidir si BD6 necesita protección frente a ejecuciones concurrentes.** El control en aplicación funciona en cargas secuenciales; un índice único requiere revisar/migrar la base existente.
3. **Mantener las pruebas automatizadas** para CV6 y CAT6 y ampliar casos cuando se introduzcan nuevos criterios.
4. **Volver a generar informes y volcados** para cualquier entrega final; la prueba aislada no modifica la calificación histórica del PDF.

## 7. Resultado final

**Respuesta breve:** se corrigieron los defectos CV, CAN y CAT señalados en la rúbrica y se verificó CAT6 con Gemini. CV6 recupera y reporta la coordenada del WKT; al no obtener CP, se rechaza conforme a R5. La compilación y las siete pruebas pasan.

## 8. Nota orientativa al aplicar la rúbrica al estado actual

Cada apartado parte de 10; se aplican los pesos indicados en el PDF. Según los defectos observados en la evaluación original y la evidencia actual:

| Apartado | Peso | Nota estimada | Aportación | Base de la estimación |
|---|---:|---:|---:|---|
| Diseño de BD | 10 % | 10,00 | 1,00 | Se mantienen referencias y tipos correctos; la carga verificada conserva la trazabilidad y los extractores evitan duplicados en ejecuciones secuenciales. |
| Extractor CV | 30 % | 10,00 | 3,00 | CV3 y CV4 se reparan e informan; CV1/CV2 se deduplican; CV6 recupera e informa la WKT. Los rechazos por CP no obtenido, incluidos CV5/CV6, son válidos por R5. |
| Extractor CAN | 30 % | 10,00 | 3,00 | CAN4/CAN6 y el informe de reparaciones se corrigieron; duplicados y falta de nombre se gestionan. Los registros sin criterios obligatorios se rechazan conforme a R5. |
| Extractor CAT | 30 % | 10,00 | 3,00 | La carga con Gemini clasificó 11/11 registros preparados; CAT1–CAT6 se observaron en ejecución, incluida Quepo con CP `08012` y coordenadas de Barcelona. |
| **Nota por criterios** | **100 %** |  | **10,00** | **0,10 × 10 + 0,30 × 10 + 0,30 × 10 + 0,30 × 10.** |

Esta **nota técnica estimada es 10,00/10**, siempre que se valore el estado actual y las cargas registradas, no los fallos históricos del PDF. No reevalúa la penalización subjetiva del profesor (comprensión, uso consciente de IA y correspondencia con la demostración); por eso no debe presentarse como una nota oficial. La nota histórica del PDF era 8,35 y no se modifica.

