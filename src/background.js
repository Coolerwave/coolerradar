/* Opens one background x.com search tab and asks its content script to
   scrape the real search page. No popup window, and nothing leaves the browser. */
(function () {
  "use strict";
  var api = globalThis.browser || globalThis.chrome;
  if (!api || !api.runtime) return;

  var workerTabId = null;

  function delay(ms) {
    return new Promise(function (resolve) {
      setTimeout(resolve, ms);
    });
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
            var lastError = api.runtime && api.runtime.lastError;
            if (lastError) reject(new Error(lastError.message));
            else resolve(value);
          }
        ])
      );
    });
  }

  function queryMatches(url, phrase) {
    try {
      var parsed = new URL(url);
      var q = parsed.searchParams.get("q") || "";
      var expected = String(phrase || "")
        .replace(/["“”]/g, "")
        .replace(/\s+/g, " ")
        .trim()
        .toLowerCase();
      var actual = q
        .replace(/["“”]/g, "")
        .replace(/\s+/g, " ")
        .trim()
        .toLowerCase();
      return parsed.pathname.replace(/\/+$/, "") === "/search" && actual === expected && expected.length > 0;
    } catch (err) {
      return false;
    }
  }

  async function waitForSearch(tabId, phrase) {
    var start = Date.now();
    var lastUrl = "";
    while (Date.now() - start < 20000) {
      var tab = await call(api.tabs, "get", [tabId]);
      lastUrl = (tab && tab.url) || lastUrl;
      if (tab && tab.status === "complete" && queryMatches(tab.url || "", phrase)) return tab;
      await delay(250);
    }
    throw new Error("Search tab did not reach the phrase. Last URL: " + (lastUrl || "(none)"));
  }

  async function sendWhenReady(tabId, message) {
    var last = null;
    for (var attempt = 0; attempt < 25; attempt++) {
      try {
        return await call(api.tabs, "sendMessage", [tabId, message]);
      } catch (err) {
        last = err;
        await delay(300);
      }
    }
    throw new Error(
      "Search tab did not respond. " + (last && last.message ? last.message : "") + " Reload the extension and the x.com tab."
    );
  }

  async function ensureWorker(url) {
    if (workerTabId != null) {
      try {
        await call(api.tabs, "update", [workerTabId, { url: url, active: false }]);
        return workerTabId;
      } catch (err) {
        workerTabId = null;
      }
    }
    var created = await call(api.tabs, "create", [{ url: url, active: false }]);
    workerTabId = created && created.id;
    if (workerTabId == null) throw new Error("Could not open a background search tab.");
    return workerTabId;
  }

  async function closeWorker() {
    if (workerTabId == null) return;
    var id = workerTabId;
    workerTabId = null;
    try {
      await call(api.tabs, "remove", [id]);
    } catch (err) {
      // The tab may already be closed.
    }
  }

  async function runSearch(message) {
    var tabId = await ensureWorker(message.url);
    await waitForSearch(tabId, message.phrase);
    var result = await sendWhenReady(tabId, {
      type: "coolerradar:scrape",
      phrase: message.phrase,
      requestId: message.requestId
    });
    return result || { posts: [], error: "empty", detail: "Search tab returned no payload." };
  }

  api.runtime.onMessage.addListener(function (message, sender, sendResponse) {
    if (!message || !message.type) return;
    if (message.type === "coolerradar:search-done") {
      closeWorker();
      sendResponse({ ok: true });
      return;
    }
    if (message.type === "coolerradar:search-tab" || message.type === "coolerradar:search-window") {
      var run = message.type === "coolerradar:search-window" ? runWindowSearch : runSearch;
      run(message).then(sendResponse).catch(function (err) {
        sendResponse({
          posts: [],
          error: message.type === "coolerradar:search-window" ? "search-window" : "search-tab",
          detail: (err && err.message) || "Search page failed."
        });
      });
      return true;
    }
  });

  async function runWindowSearch(message) {
    var created = await call(api.windows, "create", [
      { url: message.url, focused: false, type: "popup", width: 1040, height: 800 }
    ]);
    var tabId = created && created.tabs && created.tabs[0] && created.tabs[0].id;
    var windowId = created && created.id;
    if (tabId == null) throw new Error("Could not open a search window.");
    try {
      await waitForSearch(tabId, message.phrase);
      var result = await sendWhenReady(tabId, {
        type: "coolerradar:scrape",
        phrase: message.phrase,
        requestId: message.requestId
      });
      return result || { posts: [], error: "empty", detail: "Search window returned no payload." };
    } finally {
      try {
        await call(api.windows, "remove", [windowId]);
      } catch (err) {
        // The window may already be closed.
      }
    }
  }
})();