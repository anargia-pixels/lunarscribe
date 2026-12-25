/**
 * Stands in for the page start script, which Android can run after the page's own, so a
 * DOM component opened a second time still starts. The native side sends the real props
 * again once the page is ready. Import before anything else in the component.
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
