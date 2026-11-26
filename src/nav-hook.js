/**
 * Runs at document_start in the extension isolated world.
 * Wrapping history here is best-effort: X may already have closed over
 * pushState. main.js also watches location.href.
 */
(function () {
  "use strict";
  if (window.__coolerradarNav) return;
  window.__coolerradarNav = true;
  function fire() {
    window.dispatchEvent(new Event("coolerradar:navigate"));
  }
  function wrap(name) {
    var original = history[name];
    if (typeof original !== "function") return;
    history[name] = function () {
      var result = original.apply(this, arguments);
      fire();
      return result;
    };
  }
  wrap("pushState");
  wrap("replaceState");
  window.addEventListener("popstate", fire);
  window.addEventListener("pagehide", function () {
    window.__coolerradarUnloading = true;
  });
})();
