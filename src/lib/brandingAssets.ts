import type { StoreSettings } from "../features/settings/storeSettings";

type BrandingSettings = Pick<StoreSettings, "logoDataUrl" | "shopName">;

const FALLBACK_NAME = "كافيه المشروبات والبن";
const FALLBACK_ICON = "./icons/icon.svg";
const FALLBACK_APPLE_ICON = "./icons/icon-192.png";

interface BrandingDefaults {
  icon: string;
  apple: string;
  manifest: string;
}

let defaults: BrandingDefaults | null = null;
let manifestTemplate: Record<string, unknown> | null = null;
let generation = 0;
let iconCacheKey = "";
let iconCacheValue: Promise<{ small: string; large: string }> | null = null;

function ensureHeadLink(rel: string): HTMLLinkElement {
  let link = document.head.querySelector<HTMLLinkElement>(`link[rel="${rel}"]`);
  if (!link) {
    link = document.createElement("link");
    link.rel = rel;
    document.head.appendChild(link);
  }
  return link;
}

function captureDefaults(): BrandingDefaults {
  if (defaults) return defaults;
  defaults = {
    icon: ensureHeadLink("icon").getAttribute("href") || FALLBACK_ICON,
    apple: ensureHeadLink("apple-touch-icon").getAttribute("href") || FALLBACK_APPLE_ICON,
    manifest: ensureHeadLink("manifest").getAttribute("href") || "./manifest.webmanifest"
  };
  return defaults;
}

function loadImage(source: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("تعذر تحميل شعار التطبيق"));
    image.src = source;
  });
}

async function renderIcon(source: string, size: number): Promise<string> {
  const image = await loadImage(source);
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const context = canvas.getContext("2d");
  if (!context) return source;
  context.fillStyle = "#fffaf3";
  context.fillRect(0, 0, size, size);
  const padding = Math.round(size * 0.08);
  const box = size - padding * 2;
  const ratio = Math.min(box / image.width, box / image.height);
  const width = Math.max(1, Math.round(image.width * ratio));
  const height = Math.max(1, Math.round(image.height * ratio));
  context.imageSmoothingEnabled = true;
  context.imageSmoothingQuality = "high";
  context.drawImage(image, Math.round((size - width) / 2), Math.round((size - height) / 2), width, height);
  return canvas.toDataURL("image/png");
}

function buildIcons(logoDataUrl: string): Promise<{ small: string; large: string }> {
  if (iconCacheValue && iconCacheKey === logoDataUrl) return iconCacheValue;
  iconCacheKey = logoDataUrl;
  iconCacheValue = Promise.all([renderIcon(logoDataUrl, 192), renderIcon(logoDataUrl, 512)]).then(
    ([small, large]) => ({ small, large })
  );
  return iconCacheValue;
}

async function loadManifestTemplate(): Promise<Record<string, unknown>> {
  if (manifestTemplate) return structuredClone(manifestTemplate);
  const href = captureDefaults().manifest;
  try {
    const response = await fetch(href, { cache: "no-cache" });
    if (response.ok) manifestTemplate = (await response.json()) as Record<string, unknown>;
  } catch {
    // نكمل بالقالب الاحتياطي حتى لا يتعطل التطبيق.
  }
  manifestTemplate ??= {
    name: FALLBACK_NAME,
    short_name: "الكاشير",
    description: "نظام كاشير ومخزون لمحل مشروبات وبن",
    lang: "ar",
    dir: "rtl",
    theme_color: "#3f2a1d",
    background_color: "#fffaf3",
    display: "standalone",
    orientation: "portrait",
    start_url: "./",
    scope: "./",
    icons: [
      { src: "icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "icons/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "icons/icon.svg", sizes: "any", type: "image/svg+xml" }
    ]
  };
  return structuredClone(manifestTemplate);
}

function setManifestLink(link: HTMLLinkElement, href: string): void {
  const previous = link.dataset.dynamicHref;
  if (previous && previous !== href) URL.revokeObjectURL(previous);
  if (href.startsWith("blob:")) link.dataset.dynamicHref = href;
  else delete link.dataset.dynamicHref;
  link.href = href;
}

function applyDefaultAssets(): void {
  const base = captureDefaults();
  const icon = ensureHeadLink("icon");
  const apple = ensureHeadLink("apple-touch-icon");
  const manifest = ensureHeadLink("manifest");
  icon.removeAttribute("type");
  icon.href = base.icon;
  apple.href = base.apple;
  setManifestLink(manifest, base.manifest);
}

/**
 * يحدّث أيقونة المتصفح وأيقونة التثبيت وملف المانيفست من الشعار المحفوظ.
 * لا يمسّ Service Worker: يعمل على وسوم <head> فقط، ويعود للأيقونة الافتراضية عند غياب الشعار.
 */
export async function applyBrandingAssets(settings: BrandingSettings): Promise<void> {
  const current = ++generation;
  const logo = settings.logoDataUrl.trim();

  if (!logo) {
    applyDefaultAssets();
    return;
  }

  try {
    const icons = await buildIcons(logo);
    if (current !== generation) return;
    const icon = ensureHeadLink("icon");
    const apple = ensureHeadLink("apple-touch-icon");
    icon.type = "image/png";
    icon.href = icons.small;
    apple.href = icons.small;

    const manifest = await loadManifestTemplate();
    if (current !== generation) return;
    const name = settings.shopName.trim() || FALLBACK_NAME;
    const shortName = name.length > 18 ? `${name.slice(0, 18).trim()}…` : name;
    manifest.name = name;
    manifest.short_name = shortName;
    // المانيفست الديناميكي blob: يجب أن تكون البداية والنطاق مطلقين حتى تعمل التثبيتة على مسار فرعي مثل GitHub Pages.
    const appBase = new URL(".", document.baseURI).href;
    manifest.start_url = appBase;
    manifest.scope = appBase;
    manifest.icons = [
      { src: icons.small, sizes: "192x192", type: "image/png", purpose: "any" },
      { src: icons.large, sizes: "512x512", type: "image/png", purpose: "any" },
      { src: icons.large, sizes: "512x512", type: "image/png", purpose: "maskable" }
    ];
    const blob = new Blob([JSON.stringify(manifest)], { type: "application/manifest+json" });
    setManifestLink(ensureHeadLink("manifest"), URL.createObjectURL(blob));
  } catch {
    if (current === generation) applyDefaultAssets();
  }
}
