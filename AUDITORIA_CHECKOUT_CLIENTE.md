# Auditoría del checkout del cliente (ElMenu)

**Fecha:** 2026-12-03 · **Rama:** `ElMenuV.10.0`
**Motivo:** el proceso de checkout "es bastante confuso". Ejemplo textual del usuario:
> "en 'Tu Carrito 2 productos' los artículos están ahí, incluso aunque ya elegí el tipo de servicio, es decir, ya no ocupo ver qué compré porque ya lo revisé".

Objetivo del documento: dar contexto suficiente a otro agente para **diagnosticar y proponer soluciones** sin volver a descubrir el código. No se hizo ningún cambio de código como parte de esta auditoría.

---

## 1. Resumen ejecutivo

Hay **tres checkouts distintos** en el repo. Solo uno está vivo (`/basket`). Los otros dos son código muerto que sigue igual de pulido que el real, lo que hace difícil saber cuál es la fuente de verdad.

El checkout vivo **no es un wizard de página completa**: es una columna lateral (`Resumen de Compra`) dentro de la misma página del carrito. La lista de productos (`.map` sobre `groupedItems`) vive en la columna izquierda y **nunca se colapsa ni cambia** al avanzar de paso. De ahí la sensación de redundancia: el usuario ve los artículos ocupando media pantalla (o la primera pantalla completa en móvil) durante todo el proceso, incluido el pago.

A eso se suman redundancias internas concretas:

1. La dirección de entrega aparece **dos veces** en el mismo bloque de "Todo listo" (y una tercera en la tarjeta "Entrega en" del paso 2).
2. El paso 2 monta un **sub-wizard de 6 pasos** (`ModernDeliveryFlow`) con su propio mapa, búsqueda y selección de tienda, dentro del paso 2 del padre.
3. Los pasos se numeran `1, 2, 3` (delivery) pero `1, 2, 2` (pickup): el badge "3" se vuelve "2" según el tipo de servicio.
4. El total aparece en tres lugares con distinto nivel de detalle (lista, card resumen, card "Todo listo"), y el envío solo se ve dentro de "Todo listo".

---

## 2. Mapa de archivos (fuente de verdad vs. muerto)

| Archivo | Líneas | Estado | Rol |
|---|---|---|---|
| `app/(store)/basket/page.tsx` | 2022 | **VIVO** | Página del carrito **y** todo el checkout (servicio, dirección, pago, Stripe embebido) |
| `components/ModernDeliveryFlow.tsx` | 799 | **VIVO** | Sub-wizard de dirección + mapa + tienda, montado como paso 2 dentro de `/basket` |
| `components/AddressSelector.tsx` | ~350 | **VIVO** | Libreta de direcciones reutilizada (`/direcciones`, diálogo "Cambiar dirección", checkout) |
| `components/SegmentedTabs.tsx`, `components/FulfillmentMap.tsx` | — | **VIVO** | Selector tarjeta/efectivo y minimapa del pedido |
| `components/ServiceTypeSelector.tsx` | — | Muerto | Paso 1 de `StepByStepCheckout` |
| `components/StepByStepCheckout.tsx` | 796 | **MUERTO** | Wizard 3 pasos completo + `alert()` + `console.log` |
| `components/MultiGroupCheckout.tsx` | 205 | **MUERTO** | Envuelve `StepByStepCheckout`; nadie lo importa |
| `app/(store)/checkout/page.tsx` | 328 | **MUERTO** | "Finalizar Compra" con Stripe redirect; sin enlaces entrantes |
| `app/(store)/checkout-cod/page.tsx` | — | Semivivo | Solo se llega desde el código muerto `StepByStepCheckout` |
| `app/(store)/checkout-click-collect/page.tsx` | — | Vivo por otra ruta | Se llega desde `select-store` (flujo Click & Collect separado) |
| `components/MandadoCheckout.tsx`, `MandadoMapFlow.tsx` | — | Vivo, **otro producto** | Checkout de mandados; no confundir |

Verificación usada: no existe ningún `href="/checkout"`, `router.push("/checkout")` ni import de `MultiGroupCheckout` en el repo.

> **Riesgo #1:** quien mantenga esto tiende a editar el archivo equivocado (`StepByStepCheckout` es el más "bonito" y estructurado). Recomendación: borrar los muertos o marcarlos, antes de rediseñar.

---

## 3. Flujo real de punta a punta (`/basket`)

```
/basket
├─ Header: "Tu carrito" + "N productos"
├─ Columna IZQUIERDA  → lista de productos (imagen, nombre, precio, +/- , eliminar)   [siempre visible]
└─ Columna DERECHA    → "Resumen de Compra"
   ├─ Paso 1  Servicio            (toggle A Domicilio | Retiro en local)
   ├─ Paso 2  Ubicación o Dirección
   │           ├─ tarjeta "Entrega en" (si ya hay customerAddress) + botón "Cambiar dirección"
   │           └─ <ModernDeliveryFlow/>  ← sub-wizard:
   │                 address → validating → map-confirm → finding-stores → store-selection → complete
   │                 (incluye "Opciones de envío", zona, lista de tiendas)
   ├─ Paso 2' "Tu sucursal de retiro" (pickup) → spinner fijo "Cargando sucursal…" (la lista está en `false &&`)
   ├─ Paso 3  Método de pago
   │           ├─ FulfillmentMap
   │           ├─ SegmentedTabs Tarjeta | Efectivo (+ teléfono WhatsApp / teléfono contacto)
   │           ├─ textarea instrucciones de entrega
   │           ├─ card "Todo listo" → dirección (+ repetida), tiempo, subtotal, envío, tarifa, total
   │           ├─ CTA único (Pagar con tarjeta / Pagar al recibir)
   │           └─ "Powered by Stripe"
   └─ (si no hay sesión) botón "Inicia sesión para continuar"
```

Estado que gobierna todo (mismo componente, ~30 `useState`): `serviceType`, `customerAddress`, `selectedStore`, `shippingCost`, `method`, `clientSecret`, `deliveryNotes`, teléfonos, errores. Persistencia intermedia en `localStorage` (`clickCollectStore`, `checkoutGroupData`, `customerAddressStorageKey`).

---

## 4. Catálogo de problemas (ordenado por impacto en la confusión)

### P1 — La lista de productos nunca se retira (queja original)
- `app/(store)/basket/page.tsx:1170-1256` lista completa, sin colapso.
- En `lg+` convive al lado del resumen; en móvil queda **arriba** del resumen, así que cada paso obliga a hacer scroll sobre los artículos.
- Al elegir servicio, el usuario ya revisó el carrito, pero la UI no reconoce ese "ya revisé".
- No hay contador/resumen compacto en el momento de pagar (solo "Subtotal (2 productos)" dentro de "Todo listo").

### P2 — Dirección duplicada 3 veces
- `basket/page.tsx:1369-1405`: tarjeta "Entrega en" + "Cambiar dirección".
- `basket/page.tsx:1783-1825`: "Entrega en" otra vez dentro de "Todo listo" + otro "Cambiar dirección".
- `basket/page.tsx:1826-1828`: y **otra vez** la misma línea `street, city` como párrafo suelto bajo la tarjeta.
- Son dos botones distintos que abren el mismo diálogo; dos estados visuales del mismo dato.

### P3 — Sub-wizard anidado (paso 2 dentro del paso 2)
- `ModernDeliveryFlow` monta su propio flujo con mapa, "Cancelar", "Detectar mi ubicación", buscador, "Opciones de envío" y lista de tiendas, *dentro* de un paso que el padre ya rotula como 2.
- El padre ya sabe la tienda (`cartStoreId`, `filterStoreId`) pero el hijo vuelve a listar tiendas.
- Doble jerarquía de "atrás": el hijo navega internamente, el padre no tiene botón atrás (solo el hijo).
- Consecuencia: el usuario no sabe si está en el paso 2 del checkout o en el paso 3 de otra cosa.

### P4 — Numeración inconsistente
- Delivery: `1 Servicio → 2 Ubicación → 3 Método de pago` (`page.tsx:1262`, `:1364`, `:1491`).
- Pickup: `1 Servicio → 2 Tu sucursal → 2 Confirma tu retiro` (`page.tsx:1447`, `:1491`).
- No queda claro cuántos pasos faltan.

### P5 — "Cargando sucursal de retiro…" infinito
- `page.tsx:1455-1460`: spinner permanente; el selector real está detrás de `false &&` (`:1461`).
- En pickup el usuario ve un loader que nunca termina.

### P6 — El paso de pago aparece solo cuando `selectedStore` existe
- `page.tsx:1489`: `{serviceType && selectedStore && (...)}`. Si el flujo de dirección falla o queda a medias, el usuario no ve ni el CTA ni una explicación de qué falta: simplemente no hay paso 3.

### P7 — Tres verdades para el dinero
- Lista: precio por artículo y total por línea.
- "Todo listo": subtotal + envío + tarifa + total.
- Envío `0` se muestra como "Costo de envío $0 MXN" (no "Gratis") en el card, mientras `StepByStepCheckout` (muerto) sí usaba "🎉 Envío gratis".
- El envío y la tarifa **no** se ven hasta el paso 3, así que el precio "real" cambia tarde.

### P8 — `localStorage` como bus de estado entre pasos
- `clickCollectStore` se escribe en `ModernDeliveryFlow.onComplete`, en `applySelectedAddress` y en el path de pickup; se lee con TTL de 30 min en `StepByStepCheckout` (muerto) y en `/checkout` (muerto).
- `window.dispatchEvent(new Event("storeSelected"))` se emite pero **solo el componente muerto lo escucha** → señal residual.

### P9 — Puntos de entrada divergentes
- `/basket` (wizard lateral), `/select-store` → `/checkout-click-collect` (otro checkout), `/checkout` (muerto), `/checkout-cod` (alcanzable solo desde muerto). Tres diseños de "pagar" convivendo.

### P10 — Deuda técnica visible
- `console.log` con emojis y `alert()` en el flujo muerto; `any` abundante; `useBasketStore.getState()` leído dentro del render (`:1829`, `:1883`) → no reactivo.
- Encabezados/`<br/>` usados como espaciadores en la card de totales.

---

## 5. Propuestas (para que otro agente elija o combine)

### A. Colapsar el carrito al elegir servicio  ← mínimo cambio, ataca la queja
Al fijar `serviceType`, la columna izquierda se convierte en **una tarjeta compacta**:
`🛍 2 productos · $245.00  [Ver productos]`
y la lista completa queda detrás de ese toggle (o en un `Dialog`).
- Pros: cambio pequeño y localizado (solo `basket/page.tsx`), no toca el flujo ni el cobro, reversible.
- Contras: sigue siendo un checkout "de una sola página" con columna lateral.

### B. Convertir el checkout en pasos de página completa
`/basket` = solo carrito + CTA "Continuar" → `/checkout` (reusar la ruta hoy muerta) con 3 pantallas: Servicio → Entrega → Pago.
- Pros: resuelve P1, P3 y P4 de raíz; en móvil cada paso cabe en una pantalla; el carrito queda donde pertenece.
- Contras: trabajo medio-alto (mover ~1,200 líneas de estado), riesgo en Stripe embebido (`clientSecret`, contenedor ref) y en `ModernDeliveryFlow`.

### C. "Modo resumen" en la misma página (híbrido de A y B)
En cuanto hay `serviceType`, la zona superior se reduce a una barra pegajosa (`productos · total · editar`) y el foco baja al paso activo; los pasos 1/2/3 se pliegan a acordeón cerrado con su resumen de una línea ("A domicilio · Pedro Escobedo · $35").
- Pros: menos riesgo que B, corrige la jerarquía percibida y P2/P7.
- Contras: sigue habiendo sub-wizard anidado si no se aplana `ModernDeliveryFlow`.

### D. Aplanar el sub-wizard (ortogonal a A/B/C, recomendado en cualquier caso)
El paso 2 debería ser: libreta de direcciones (`AddressSelector`) + mapa de confirmación + confirmación de tienda **asignada** (no seleccionable si ya viene del carrito), sin repetir buscador ni "Opciones de envío".
- Elimina P3 y refuerza P4.

### E. Limpieza previa (bajo riesgo, alto retorno)
Borrar `StepByStepCheckout.tsx`, `MultiGroupCheckout.tsx`, `ServiceTypeSelector.tsx`, `app/(store)/checkout/page.tsx`, `app/(store)/checkout-cod/page.tsx` (si se confirma que nadie entra) y los `dispatchEvent("storeSelected")` huérfanos. Hacerlo **antes** de rediseñar evita que el siguiente agente "arregle" el archivo equivocado.

---

## 6. Preguntas abiertas que definen la solución

1. ¿El checkout debe seguir viviendo en `/basket` o se acepta una ruta/estado separado? (A/B/C)
2. ¿La tienda de entrega es la del carrito (`cartStoreId`) o el usuario realmente puede elegir otra desde el paso 2? Hoy `filterStoreId` la restringe, pero la UI de "Opciones de envío" sugiere elegir.
3. ¿Retiro en local debe tener su propio paso con lista de sucursales o heredarse de la tienda del carrito? (hoy: spinner infinito, P5)
4. ¿Se permite editar cantidades después de elegir servicio? Si sí, el carrito compacto necesita el affordance (A/C).
5. ¿Se eliminan ya los checkouts muertos (E) o se conservan como referencia de diseño?

---

## 7. Restricciones y convenciones del proyecto

- Marca: navy `#09193B`, rojo `#EB1902` (hover `#850C22`), botones en mayúsculas y `font-black` en el CTA de pago.
- Estilo actual del checkout: bordes `border-2 border-gray-200`, sin `rounded` en la lista y el resumen, cards planas.
- Nunca mostrar el monto del envío ni el beneficio en "Opciones de envío": el usuario pidió dejar **solo** `Zona: <nombre>` (`ModernDeliveryFlow.tsx:599-604`).
- Programar entrega/recolección está **deshabilitado a propósito** (`FulfillmentTimingPicker` desmontado; siempre "lo antes posible").
- Verificación disponible: `npx tsc --noEmit` y `npm run test:drive`. No hay tests de checkout; validación visual la hace el usuario (el login Clerk + GPS impiden renderizar el flujo completo de forma automatizada).
