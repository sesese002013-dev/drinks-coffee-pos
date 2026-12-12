import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { VitePWA } from "vite-plugin-pwa";
import { defineConfig } from "vite";

export default defineConfig({
  base: "./",
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: "autoUpdate",
      workbox: {
        skipWaiting: true,
        clientsClaim: true,
        cleanupOutdatedCaches: true
      },
      includeAssets: ["icons/icon.svg", "icons/icon-192.png", "icons/icon-512.png", "fonts/*.woff2"],
      manifest: {
        name: "كاشير المشروبات والبن",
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
      }
    })
  ]
});
