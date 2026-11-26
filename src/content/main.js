(function () {
  "use strict";
  var CR = globalThis.CR;
  var lastHref = location.href;

  function applyComposer() {
    if (window.name === "coolerradar-search") return;
    try {
      if (CR.settings && CR.settings.showComposerButton) CR.syncComposers(CR.onComposerCheck);
      else CR.removeComposerButtons();
    } catch (err) {
      // Composer chrome can rerender while we attach. The next scan tries again.
    }
  }

  function scan() {
    if (window.name === "coolerradar-search") return;
    applyComposer();
    if (CR.suppressPanel) return;
    if (CR.busy) {
      if (CR.currentJob && CR.profileHandleFromLocation() === CR.currentJob.handle) {
        var slot = document.getElementById("coolerradar-slot");
        if (!slot || !slot.isConnected) {
          var live = CR.progressState || {
            type: "progress",
            handle: CR.currentJob.handle,
            own: !!CR.currentJob.own,
            checked: CR.currentJob.checked || 0,
            total: CR.currentJob.total || 0,
            detail: CR.currentJob.detail || "",
            onCancel: CR.requestCancel
          };
          if (CR.applyProgress) CR.applyProgress(live);
          else CR.renderPanel(live);
        }
      }
      return;
    }
    var handle = CR.profileHandleFromLocation();
    if (!handle) return;
    var existing = document.getElementById("coolerradar-slot");
    if (existing && existing.isConnected && existing.dataset.handle === handle) return;
    if (CR.lastView && CR.lastView.handle === handle && CR.lastView.type && CR.lastView.type !== "idle") {
      CR.renderPanel(CR.lastView);
      return;
    }
    if (CR.settings && CR.settings.showProfileButton) CR.showIdle(handle);
  }

  var scheduled = false;
  function scheduleScan() {
    if (scheduled) return;
    scheduled = true;
    setTimeout(function () {
      scheduled = false;
      scan();
    }, 250);
  }

  async function onRoute() {
    if (window.name === "coolerradar-search") return;
    if (CR.busy) {
      scheduleScan();
      return;
    }
    try {
      var resumed = await CR.resumeJobIfAny();
      if (resumed) return;
    } catch (err) {
      // A failed resume should still leave the profile button in place.
    }
    scan();
  }

  function watchUrl() {
    if (location.href !== lastHref) {
      lastHref = location.href;
      onRoute();
    }
  }

  async function start() {
    window.addEventListener("pagehide", function () {
      window.__coolerradarUnloading = true;
      CR.unloading = true;
    });
    if (window.name === "coolerradar-search") {
      CR.startSearchWorker();
      return;
    }
    try {
      await CR.loadSettings();
    } catch (err) {
      CR.settings = CR.normalizeSettings(null);
    }
    try {
      CR.extensionApi().storage.onChanged.addListener(function (changes, area) {
        if (area !== "local" || !changes["cr:settings"]) return;
        CR.settings = CR.normalizeSettings(changes["cr:settings"].newValue);
        if (!CR.settings.showProfileButton && !CR.busy) {
          var idle = document.getElementById("coolerradar-slot");
          if (idle && idle.dataset.hold !== "1") idle.remove();
        }
        scan();
      });
    } catch (err) {
      // Settings still apply for this page load.
    }
    try {
      CR.extensionApi().runtime.onMessage.addListener(function (message, sender, sendResponse) {
        if (!message || !message.type) return;
        if (message.type === "coolerradar:scrape") {
          CR.log("scrape message", message.requestId, message.phrase, location.href);
          CR.waitAndScrape(message.phrase)
            .then(function (result) {
              var session = CR.inspectSession();
              result.detail =
                (result.detail ? result.detail + " " : "") + "Signals: " + CR.sessionSummary(session);
              CR.log("scrape reply", result.error || "ok", result.detail);
              sendResponse(result);
            })
            .catch(function (err) {
              sendResponse({
                posts: [],
                error: "scrape",
                detail: "Step: scrape search tab. " + (err && err.message ? err.message : "failed") + " URL: " + location.href
              });
            });
          return true;
        }
        if (message.type !== "coolerradar:check") return;
        if (window.name === "coolerradar-search") {
          sendResponse({ ok: false, reason: "search-window" });
          return;
        }
        sendResponse(CR.requestProfileCheck(message.limit));
      });
    } catch (err) {
      CR.log("could not listen for the toolbar popup", err && err.message);
    }
    try {
      await CR.sweepOldJobs();
    } catch (err) {
      // Cache cleanup is optional.
    }
    var resumed = false;
    try {
      resumed = await CR.resumeJobIfAny();
    } catch (err) {
      resumed = false;
    }
    if (!resumed) scan();
    window.addEventListener("coolerradar:navigate", scheduleScan);
    window.addEventListener("popstate", scheduleScan);
    setInterval(watchUrl, 500);
    var root = document.body || document.documentElement;
    if (root && typeof MutationObserver === "function") {
      var observer = new MutationObserver(scheduleScan);
      observer.observe(root, { childList: true, subtree: true });
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", start, { once: true });
  } else {
    start();
  }
})();
