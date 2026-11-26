(function () {
  "use strict";
  var CR = globalThis.CR;

  CR.abortError = function abortError() {
    var err = new Error("Cancelled");
    err.name = "AbortError";
    return err;
  };

  CR.sleep = function sleep(ms, signal) {
    return new Promise(function (resolve, reject) {
      if (signal && signal.aborted) {
        reject(CR.abortError());
        return;
      }
      var timer = setTimeout(function () {
        if (signal) signal.removeEventListener("abort", onAbort);
        resolve();
      }, ms);
      function onAbort() {
        clearTimeout(timer);
        reject(CR.abortError());
      }
      if (signal) signal.addEventListener("abort", onAbort, { once: true });
    });
  };

  CR.uid = function uid() {
    if (globalThis.crypto && typeof crypto.randomUUID === "function") return crypto.randomUUID();
    return String(Date.now()) + "-" + Math.random().toString(16).slice(2);
  };

  CR.trace = CR.trace || [];

  CR.noteInvalidated = function noteInvalidated(err) {
    var message = (err && err.message) || String(err || "");
    if (!/Extension context invalidated|context invalidated/i.test(message)) return false;
    if (CR._reloadShown) return true;
    CR._reloadShown = true;
    try {
      if (CR.renderPanel) {
        CR.renderPanel({
          type: "note",
          handle: CR.profileHandleFromLocation ? CR.profileHandleFromLocation() || "" : "",
          message: "CoolerRadar was updated, reload this tab."
        });
      }
    } catch (renderErr) {
      // The extension context is already gone.
    }
    return true;
  };

  CR.log = function log() {
    var args = Array.prototype.slice.call(arguments);
    var line = args
      .map(function (part) {
        if (part == null) return "";
        if (typeof part === "string") return part;
        try {
          return JSON.stringify(part);
        } catch (err) {
          return String(part);
        }
      })
      .join(" ");
    CR.trace.push(line);
    if (CR.trace.length > 10) CR.trace.shift();
    args.unshift("[CoolerRadar]");
    try {
      console.info.apply(console, args);
    } catch (err) {
      // Logging must not break a check.
    }
  };
})();
