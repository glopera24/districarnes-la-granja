import { chromium } from "playwright";
import fs from "node:fs/promises";
import path from "node:path";

const BASE = "https://www.carneslakota.com/tienda/";
const ROOT = process.cwd();
const OUT = path.join(ROOT, "lakota-export");
const IMAGE_DIR = path.join(ROOT, "assets", "catalogo");
const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
const productsByUrl = new Map();

const clean = (s = "") => s.replace(/\s+/g, " ").trim();
const slug = (s = "") => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "")
  .toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 65);

function categoryFrom(text = "") {
  const t = text.toLowerCase();
  if (t.includes("pollo")) return "Pollo";
  if (t.includes("cerdo")) return "Cerdo";
  if (t.includes("ternera")) return "Ternera";
  if (t.includes("pavo")) return "Pavo";
  if (t.includes("pescado") || t.includes("marisco") || t.includes("calamar") || t.includes("camar")) return "Pescados y mariscos";
  if (t.includes("combo")) return "Combos";
  if (t.includes("res") || t.includes("carne") || t.includes("cadera") || t.includes("lomo") || t.includes("bife")) return "Res";
  return "Otros";
}

async function collectVisibleCards() {
  const cards = await page.locator("li.product, .product.type-product").evaluateAll(nodes =>
    nodes.map(node => {
      const link = node.querySelector("a.woocommerce-LoopProduct-link, a.woocommerce-loop-product__link, a[href*='/producto/']");
      const img = node.querySelector("img");
      const cats = [...node.querySelectorAll(".posted_in a, .product-cat a, .product-category a, .ast-woo-product-category")]
        .map(x => x.textContent.trim()).filter(Boolean);
      return {
        name: node.querySelector(".woocommerce-loop-product__title, h2, h3")?.textContent?.trim() || img?.alt || "",
        url: link?.href || "",
        image: img?.getAttribute("data-large_image") || img?.getAttribute("data-src") ||
          img?.getAttribute("data-lazy-src") || img?.getAttribute("srcset")?.split(",")[0]?.trim()?.split(" ")[0] ||
          img?.currentSrc || img?.src || "",
        alt: img?.alt || "",
        price: node.querySelector(".price")?.innerText?.trim() || "",
        category: cats.join(", ")
      };
    })
  );
  for (const c of cards) {
    if (!c.name || !c.url) continue;
    const key = c.url.split("?")[0].replace(/\/$/, "");
    if (!productsByUrl.has(key)) productsByUrl.set(key, c);
  }
}

try {
  await fs.mkdir(OUT, { recursive: true });
  await fs.mkdir(IMAGE_DIR, { recursive: true });
  await page.goto(BASE, { waitUntil: "domcontentloaded", timeout: 90000 });
  await page.waitForTimeout(1800);

  // Collect each batch BEFORE clicking "load more"; never discard earlier batches.
  for (let batch = 0; batch < 30; batch++) {
    await collectVisibleCards();
    const before = await page.locator("li.product, .product.type-product").count();
    const loadMore = page.getByRole("button", { name: /cargar más productos|load more/i }).first()
      .or(page.getByText(/cargar más productos|load more/i).first());
    if (!(await loadMore.count())) break;
    try {
      await loadMore.scrollIntoViewIfNeeded();
      await loadMore.click({ timeout: 8000 });
      await page.waitForFunction(
        previous => document.querySelectorAll("li.product, .product.type-product").length > previous,
        before, { timeout: 20000 }
      );
      await page.waitForTimeout(500);
    } catch {
      break;
    }
  }

  // Also traverse conventional WooCommerce pagination, collecting every page.
  const next = page.locator("a.next.page-numbers, a[rel='next']").first();
  if (await next.count()) {
    let href = await next.getAttribute("href");
    const visited = new Set();
    while (href && !visited.has(href) && visited.size < 30) {
      visited.add(href);
      await page.goto(href, { waitUntil: "domcontentloaded", timeout: 60000 });
      await page.waitForTimeout(700);
      await collectVisibleCards();
      const n = page.locator("a.next.page-numbers, a[rel='next']").first();
      href = await n.count() ? await n.getAttribute("href") : null;
    }
  }

  console.log(`Productos únicos encontrados en listados: ${productsByUrl.size}`);
  const products = [];
  let index = 0;

  for (const item of productsByUrl.values()) {
    index++;
    let detail = {};
    try {
      await page.goto(item.url, { waitUntil: "domcontentloaded", timeout: 60000 });
      await page.waitForTimeout(300);
      detail = await page.evaluate(() => {
        const gallery = document.querySelector(".woocommerce-product-gallery__image img, img.wp-post-image");
        const og = document.querySelector('meta[property="og:image"]');
        const desc = document.querySelector(".woocommerce-product-details__short-description, .woocommerce-Tabs-panel--description");
        const price = document.querySelector(".summary .price");
        const sku = document.querySelector(".sku")?.textContent?.trim() || "";
        const variants = [...document.querySelectorAll("form.variations_form select option")]
          .map(o => o.textContent.trim()).filter(x => x && !/elige una opción|choose an option/i.test(x));
        const categories = [...document.querySelectorAll(".posted_in a")].map(a => a.textContent.trim());
        return {
          image: gallery?.getAttribute("data-large_image") || gallery?.getAttribute("data-src") || gallery?.src || og?.content || "",
          description: desc?.innerText?.trim() || "",
          price: price?.innerText?.trim() || "",
          sku, presentations: variants, categories
        };
      });
    } catch (error) {
      detail.note = `Detalle no leído: ${error.message}`;
    }

    const imageUrl = detail.image || item.image;
    let localImage = "";
    if (imageUrl && /^https?:\/\//i.test(imageUrl)) {
      try {
        const response = await page.request.get(imageUrl, { timeout: 30000 });
        if (response.ok()) {
          const contentType = response.headers()["content-type"] || "";
          const ext = contentType.includes("png") ? "png" : contentType.includes("webp") ? "webp" : "jpg";
          const filename = `${String(index).padStart(3, "0")}-${slug(item.name)}.${ext}`;
          await fs.writeFile(path.join(IMAGE_DIR, filename), await response.body());
          localImage = `assets/catalogo/${filename}`;
        }
      } catch {}
    }

    const sourceCategory = clean((detail.categories || []).join(", ") || item.category);
    products.push({
      id: detail.sku || `LAK-${String(index).padStart(3, "0")}`,
      name: clean(item.name),
      category: categoryFrom(`${item.name} ${sourceCategory}`),
      sourceCategory,
      priceLabel: clean(detail.price || item.price) || "Consultar",
      description: clean(detail.description || ""),
      presentations: detail.presentations || [],
      sku: detail.sku || "",
      image: localImage || "",
      sourceUrl: item.url,
      sourceImageAlt: item.alt,
      active: true,
      featured: false,
      imageDownloaded: Boolean(localImage),
      extractionNote: detail.note || (localImage ? "" : "Imagen individual no descargada; revisar ficha de origen.")
    });
    console.log(`[${index}/${productsByUrl.size}] ${item.name}${localImage ? " ✓ imagen" : " · sin imagen"}`);
  }

  await fs.writeFile(path.join(OUT, "products-lakota.json"), JSON.stringify(products, null, 2), "utf8");
  await fs.writeFile(path.join(ROOT, "products.json"), JSON.stringify(products, null, 2), "utf8");

  // Update the storefront product array only when the source pattern is found.
  const htmlPath = path.join(ROOT, "index.html");
  let html = await fs.readFile(htmlPath, "utf8");
  const match = html.match(/let products=(\[[\s\S]*?\]);\s*const cats=/);
  if (match) {
    html = html.replace(match[0], `let products=${JSON.stringify(products)};\nconst cats=`);
    await fs.writeFile(htmlPath, html, "utf8");
  } else {
    console.warn("No se reemplazó el catálogo incrustado: patrón no encontrado.");
  }

  const downloaded = products.filter(p => p.imageDownloaded).length;
  console.log(`\nRESUMEN: ${products.length} productos únicos; ${downloaded} imágenes individuales descargadas.`);
  console.log("Revisa lakota-export/products-lakota.json antes de publicar.");
} finally {
  await browser.close();
}
