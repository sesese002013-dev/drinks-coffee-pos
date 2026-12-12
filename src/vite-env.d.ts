/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_GOOGLE_CLIENT_ID?: string;
  readonly VITE_BACKUP_DEBOUNCE_MS?: string;
  readonly VITE_DEMO_MODE?: string;
}

declare const __DEMO_SNAPSHOT__: unknown;

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
