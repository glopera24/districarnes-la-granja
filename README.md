# DISTRICARNES LA GRANJA G.R.

## Corrección del catálogo e imágenes

La tienda ahora carga los productos desde `products.json` al iniciar. El catálogo contiene 101 productos y las 101 rutas de imagen fueron verificadas dentro de `assets/catalogo/`.

También se corrigió la carga inicial para eliminar una sola vez el catálogo antiguo que quedaba guardado en el navegador (`dg_products`). Las modificaciones posteriores realizadas desde el panel administrativo continúan guardándose en el navegador.

## Ejecutar en Windows

1. Descomprime el ZIP.
2. Abre PowerShell dentro de la carpeta `districarnes_la_granja`.
3. Ejecuta:

```powershell
npm install
npm run dev
```

4. Abre la dirección local que indique Vite, normalmente `http://localhost:5173`.

**Importante:** no abras `index.html` con doble clic. Debes iniciar Vite con `npm run dev`, porque la tienda carga `products.json` mediante `fetch`.

Si tenías abierta la versión anterior, detén el servidor con `Ctrl + C`, vuelve a ejecutar `npm run dev` y recarga el navegador con `Ctrl + Shift + R`.

## Catálogo

- `products.json`: catálogo que consume la página.
- `lakota-export/products-lakota.json`: copia de referencia de la extracción.
- `assets/catalogo/`: 101 imágenes individuales.
- `scripts/scrape-lakota.mjs`: script de extracción.

Las imágenes que no carguen mostrarán el logo como respaldo, nunca una foto genérica de las neveras.


## Publicación en Vercel (corrección de imágenes)

Los archivos estáticos están dentro de `public/`: Vite los copia a `dist/` durante `npm run build`. El catálogo se sirve desde `/products.json` y las fotos desde `/assets/catalogo/`.
