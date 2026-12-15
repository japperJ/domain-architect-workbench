import { TASK_REPORT_PATH_SOURCE } from "./taskReportRoute";

export const THEME_STORAGE_KEY = "daw-theme";

/**
 * Runs synchronously in <head> before first paint so the stored or system
 * theme is applied to <html> without a flash of the wrong theme. Task Report
 * routes always use the light palette and never apply the app theme. The
 * report path rule is shared with the in-app route check.
 */
export const THEME_INIT_SCRIPT = `(function(){try{var r=document.documentElement;var p=window.location.pathname;if(new RegExp(${JSON.stringify(
  TASK_REPORT_PATH_SOURCE,
)}).test(p)){r.classList.remove("dark");r.style.colorScheme="light";return;}var t=window.localStorage.getItem(${JSON.stringify(
  THEME_STORAGE_KEY,
)});var d=t==="dark"||(t!=="light"&&window.matchMedia("(prefers-color-scheme: dark)").matches);r.classList.toggle("dark",d);r.style.colorScheme=d?"dark":"light";}catch(e){}})();`;
