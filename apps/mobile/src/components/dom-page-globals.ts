/**
 * Stands in for Expo's page start script, which Android can run after the page's own
 * script. Without these values at that moment, the page decides it is outside a WebView
 * and can never call the app. The native side sends the real props again once the page
 * is ready. `metro.config.js` runs this file before every other module of a page.
 */
declare global {
  interface Window {
    $$EXPO_DOM_HOST_OS?: string;
    $$EXPO_INITIAL_PROPS?: {
      names: string[];
      props: Record<string, never>;
    };
  }
}

window.$$EXPO_DOM_HOST_OS ??= /android/iu.test(navigator.userAgent)
  ? "android"
  : "ios";

window.$$EXPO_INITIAL_PROPS ??= { names: [], props: {} };

export {};
