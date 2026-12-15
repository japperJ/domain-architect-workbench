export const THEME_STORAGE_KEY = "daw-theme";

/**
 * Runs synchronously in <head> before first paint so the stored or system
 * theme is applied to <html> without a flash of the wrong theme.
 */
export const THEME_INIT_SCRIPT = `(function(){try{var t=window.localStorage.getItem(${JSON.stringify(
  THEME_STORAGE_KEY,
)});var d=t==="dark"||(t!=="light"&&window.matchMedia("(prefers-color-scheme: dark)").matches);var r=document.documentElement;r.classList.toggle("dark",d);r.style.colorScheme=d?"dark":"light";}catch(e){}})();`;
