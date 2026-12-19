/// <reference types="vite/client" />

interface ImportMetaEnv {
  /**
   * Optional analytics ID: a Google Tag Manager container (GTM-XXXXXXX) or a
   * GA4 measurement ID (G-XXXXXXXXXX). Empty or unset = no analytics.
   */
  readonly VITE_ANALYTICS_ID?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
