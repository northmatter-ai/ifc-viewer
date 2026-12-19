/**
 * Optional analytics: Google Tag Manager (GTM-XXXXXXX) or Google Analytics 4
 * (G-XXXXXXXXXX).
 *
 * Off by default: nothing is loaded and no request leaves the page unless the
 * site was built with VITE_ANALYTICS_ID set (see .env.example). Forks and
 * self-hosted builds therefore have no tracking unless their owner opts in.
 *
 * The app itself never pushes file names, model contents or properties to the
 * dataLayer. With GTM, what is collected also depends on the container's
 * configuration (see README → Analytics).
 */
const GTM_ID = /^GTM-[A-Z0-9]+$/i;
const GA4_ID = /^G-[A-Z0-9]+$/i;

declare global {
  interface Window {
    dataLayer?: unknown[];
    gtag?: (...args: unknown[]) => void;
  }
}

export function initAnalytics(id = import.meta.env.VITE_ANALYTICS_ID?.trim()) {
  if (!id) return;

  let src: string;
  window.dataLayer = window.dataLayer || [];
  window.gtag = function gtag() {
    // gtag expects the arguments object itself, not an array.
    // eslint-disable-next-line prefer-rest-params
    window.dataLayer!.push(arguments);
  };

  if (GTM_ID.test(id)) {
    // Standard GTM bootstrap: the container needs the gtm.js start event.
    window.dataLayer.push({ "gtm.start": Date.now(), event: "gtm.js" });
    src = `https://www.googletagmanager.com/gtm.js?id=${encodeURIComponent(id)}`;
  } else if (GA4_ID.test(id)) {
    window.gtag("js", new Date());
    window.gtag("config", id);
    src = `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(id)}`;
  } else {
    console.warn(`[ifc-viewer] Ignoring VITE_ANALYTICS_ID "${id}": expected GTM-XXXXXXX or G-XXXXXXXXXX.`);
    return;
  }

  // Load after the app is up so analytics never delays the viewer.
  const load = () => {
    const script = document.createElement("script");
    script.async = true;
    script.src = src;
    document.head.append(script);
  };
  if (document.readyState === "complete") load();
  else window.addEventListener("load", load, { once: true });
}
