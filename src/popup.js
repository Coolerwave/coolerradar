(function () {
  "use strict";
  var CR = globalThis.CR;

  function extensionApi() {
    if (globalThis.browser && globalThis.browser.tabs) return globalThis.browser;
    return globalThis.chrome;
  }

  function call(target, method, args) {
    var result;
    try {
      result = target[method].apply(target, args);
    } catch (err) {
      result = null;
    }
    if (result && typeof result.then === "function") return result;
    return new Promise(function (resolve, reject) {
      target[method].apply(
        target,
        args.concat([
          function (value) {
            var runtime = extensionApi().runtime;
            var lastError = runtime && runtime.lastError;
            if (lastError) reject(new Error(lastError.message));
            else resolve(value);
          }
        ])
      );
    });
  }

  function profileFromUrl(raw) {
    if (!raw) return null;
    var url;
    try {
      url = new URL(raw);
    } catch (err) {
      return null;
    }
    var host = url.hostname.toLowerCase();
    if (host !== "x.com" && host !== "twitter.com" && host !== "mobile.x.com" && host !== "mobile.twitter.com") {
      return null;
    }
    return CR.profileHandleFromPath(url.pathname);
  }

  var where = document.getElementById("where");
  var summary = document.getElementById("summary");
  var quick = document.getElementById("quick");
  var full = document.getElementById("full");
  var status = document.getElementById("status");
  var profileToggle = document.getElementById("profile-toggle");
  var composerToggle = document.getElementById("composer-toggle");
  var active = null;

  function setStatus(text) {
    status.hidden = !text;
    status.textContent = text || "";
  }

  async function init() {
    var settings = await CR.loadSettings();
    profileToggle.checked = !!settings.showProfileButton;
    composerToggle.checked = settings.showComposerButton !== false;

    var tabs = await call(extensionApi().tabs, "query", [{ active: true, currentWindow: true }]);
    active = tabs && tabs[0];
    var handle = profileFromUrl(active && active.url);
    if (!handle) {
      where.textContent = "Open your own profile on x.com to check it.";
      quick.disabled = true;
      full.disabled = true;
      return;
    }
    where.textContent = "Profile @" + handle;
    quick.disabled = false;
    full.disabled = false;
    try {
      var audit = await CR.loadAudit(handle);
      if (audit && audit.summary) {
        var line = audit.partial
          ? CR.partialHeadline(audit.summary.checked, audit.planned || audit.summary.checked)
          : audit.ownProfile
            ? CR.ownSummaryLine(audit.summary)
            : CR.otherProfileHeadline(audit.summary);
        if (audit.newMatchIds && audit.newMatchIds.length) {
          line += " " + CR.newMatchLine(audit.newMatchIds.length);
        }
        summary.hidden = false;
        summary.textContent = line;
      }
    } catch (err) {
      summary.hidden = true;
    }
  }

  profileToggle.addEventListener("change", function () {
    CR.saveSettings({ showProfileButton: profileToggle.checked }).catch(function (err) {
      setStatus(err && err.message ? err.message : "Could not save the setting.");
    });
  });

  composerToggle.addEventListener("change", function () {
    CR.saveSettings({ showComposerButton: composerToggle.checked }).catch(function (err) {
      setStatus(err && err.message ? err.message : "Could not save the setting.");
    });
  });

  function startCheck(limit) {
    if (!active || !active.id) return;
    quick.disabled = true;
    full.disabled = true;
    setStatus("");
    call(extensionApi().tabs, "sendMessage", [active.id, { type: "coolerradar:check", limit: limit }])
      .then(function () {
        window.close();
      })
      .catch(function () {
        quick.disabled = false;
        full.disabled = false;
        setStatus("Reload this x.com tab, then click the toolbar icon again.");
      });
  }

  quick.addEventListener("click", function () {
    startCheck(10);
  });
  full.addEventListener("click", function () {
    startCheck(25);
  });

  init().catch(function (err) {
    where.textContent = "Open your own profile on x.com to check it.";
    setStatus(err && err.message ? err.message : "");
  });
})();