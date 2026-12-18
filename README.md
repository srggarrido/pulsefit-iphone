# PulseFit para iPhone (PWA)

Versión web instalable (**PWA**) de **PulseFit** diseñada específicamente para **iPhone (iOS Safari)** — funciona **100% en local y offline** en el teléfono, sin App Store, sin caducidad, sin servidor y sin VPN.

👉 **Abrir e instalar en iPhone:** https://srggarrido.github.io/pulsefit-iphone/

> ¿Buscas la versión nativa para Android y reloj Wear OS? Está en [`srggarrido/pulsefit-android`](https://github.com/srggarrido/pulsefit-android).

## Cómo instalarla en iPhone

1. Abre **https://srggarrido.github.io/pulsefit-iphone/** desde **Safari** en tu iPhone.
2. Pulsa el botón **Compartir** (cuadrado con flecha hacia arriba) → **«Añadir a pantalla de inicio»** → **Añadir**.
3. Abre **PulseFit** desde tu pantalla de inicio y completa el cuestionario inicial para crear tu plan personalizado desde cero.
4. *(Opcional)* En **Perfil**, pulsa **«⬇️ Descargar los 137 GIFs para entrenar offline»** para que todas las animaciones 3D funcionen incluso sin cobertura o en Modo Avión.

## Novedades (v1.3.2)

- **Temporizador de cardio y descanso a prueba de Netflix / segundo plano:** ahora ambos cronómetros calculan el tiempo mediante hora real del sistema (`Date.now()`) y se sincronizan automáticamente al volver a la app (`visibilitychange` / `pageshow`), completando el bloque `✓` al instante si terminó mientras veías una serie o con la pantalla bloqueada.

- **Volumen real `×2` en unilaterales (`KG/LADO`) + Hip Thrust (Mancuerna / Máquina):** Remo Serrucho, Curl Concentrado y Patada de Tríceps multiplican automáticamente ×2 lados; Hip Thrust actualizado para mancuerna o máquina y nota por pierna en Gemelos.

- **Reanudación blindada sin perder tiempo ni progreso:** volver a abrir o tocar el mismo día con una sesión en curso la reanuda directamente manteniendo intactos el cronómetro y las series completadas.
- **Tábata automático para Planchas + Superserie/Triserie de Core:** se activa automáticamente al pasar a **Plancha RKC (`#87`)** o **Plancha Lateral (`#88`)** (con `30s/lado` y `10s` para cambiar de lado en superserie), marca cada ronda `✓` al completar y enlaza el Día Opcional en Triserie de Core (`S1 → S2 → S3`).
- **Sin pesos en abdominales de peso corporal ni estiramientos:** oculta la columna `KG` y muestra `SEG`/`REPS` en planchas, Dead Bug, Bird-Dog y estiramientos/movilidad (conservando `KG` en poleas).
- **Eliminar sesiones del historial (`🗑️`):** botón a la izquierda de cada sesión (lejos de la flecha desplegable para evitar toques accidentales) con diálogo de confirmación.
- **Vista previa sin iniciar (`👁️ Ver`):** ojea todos los ejercicios, series y animaciones de cualquier día sin arrancar el entrenamiento ni el cronómetro.
- **Cardio final en 5 máquinas + Cinta Inclinada (Método 12-3-30):** cambia sobre la marcha entre **Bici**, **Elíptica**, **Remo Concept2**, **Esquí Concept2** o **Cinta Inclinada** (preconfigurada a `15 min · 4,5 km/h · 6%` ajustable, con recordatorio de la meta final `30 min · 4,8 km/h · 12% sin agarrarte`).
- **Progresión suave y sostenible:** consolida mínimo 3 sesiones antes de sugerir una subida gradual solo en Serie 1 y suaviza automáticamente saltos bruscos en ejercicios de aislamiento.
- **Avance fiable al día siguiente:** al finalizar una sesión, la app recomienda automáticamente el siguiente día real del ciclo.
- **Historial inteligente y agrupado por Mes / Semana:** alterna entre **«Este ciclo» / «Este mes» / «Total»**, tiempo total y por sesión en formato **`Xh Ym`** a partir de 60 min, última sesión desplegada y anteriores compactas en 1 línea (desplegables al tocar).
- **Gráficas de evolución (`📊 Gráficas`):** evolución del **Volumen total por sesión** (con media del periodo) y evolución del **Peso máximo (kg) por ejercicio** con selector de ejercicios registrados.
- **Copia de seguridad directa a Google Drive / iCloud:** comparte y guarda tu copia JSON en 1 toque mediante la hoja nativa de compartir de iOS (con recordatorio automático opcional al terminar cada entreno).
- **Modo Circuito Continuo / Series con 1 toque:** alterna en cualquier sesión entre **Circuito** (`0s` entre estaciones, `90s` solo al completar la vuelta completa) y **Series** (descanso entre series del mismo ejercicio, sin descanso innecesario al cambiar de actividad).
- **Volumen real en mancuernas bilaterales (`KG/MANC`):** en ejercicios con dos mancuernas anotas el peso de una sola mancuerna y el volumen total multiplica automáticamente ×2 (sin duplicar ejercicios de una mancuerna como Goblet o Serrucho).
- **Caché offline inteligente:** las actualizaciones de la app conservan intactos los 137 GIFs ya descargados en tu iPhone.

## Privacidad

Todos los entrenamientos, pesos, récords PR, planes personalizados y medidas se guardan **exclusivamente en local dentro del iPhone** (`localStorage`), con copia de seguridad exportable/importable en JSON. No se envía ningún dato personal a GitHub ni a servidores externos.
