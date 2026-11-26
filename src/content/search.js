(function () {
  "use strict";
  var CR = globalThis.CR;

  CR.searchWindow = null;

  CR.waitAndScrape = async function waitAndScrape(phrase) {
    var start = Date.now();
    var sawResultsAt = 0;
    var loginSince = 0;
    var wrongSince = 0;
    var lastState = "";
    CR.log("scrape start", phrase, location.href);
    while (Date.now() - start < 22000) {
      if (CR.unloading || window.__coolerradarUnloading) {
        CR.log("scrape aborted, page unloading", location.href);
        return { error: "navigated", posts: [], detail: location.href };
      }
      var state = CR.searchPageState(phrase);
      if (state !== lastState) {
        CR.log("scrape state", state, location.pathname, "posts", document.querySelectorAll(CR.SEL.post).length);
        lastState = state;
      }
      if (state === "login") {
        if (!loginSince) loginSince = Date.now();
        if (Date.now() - loginSince >= 1200) {
          var loginDetail = "Step: search tab. URL " + location.href;
          CR.log("scrape login page", loginDetail);
          return { error: "login", posts: [], detail: loginDetail };
        }
      } else {
        loginSince = 0;
      }
      if (state === "wrong-page") {
        if (!wrongSince) wrongSince = Date.now();
        if (Date.now() - wrongSince >= 2500) {
          var wrongDetail = "Step: search tab left the results page. URL " + location.href;
          CR.log("scrape left search", wrongDetail);
          return { error: "navigated", posts: [], detail: wrongDetail };
        }
      } else {
        wrongSince = 0;
      }
      if (state === "rate") {
        CR.log("scrape rate limit", location.href);
        return { error: "rate", posts: [], detail: location.href };
      }
      if (state === "empty") {
        CR.log("scrape empty results", phrase);
        return { posts: [], error: null };
      }
      if (state === "results") {
        if (!sawResultsAt) sawResultsAt = Date.now();
        if (Date.now() - sawResultsAt >= 1200) {
          CR.expandShowMore(document);
          var posts = CR.parseSearchHits(document);
          CR.log("scrape results", posts.length, phrase);
          return { posts: posts, error: null };
        }
      }
      await CR.sleep(200);
    }
    var finalState = CR.searchPageState(phrase);
    if (finalState === "empty" || finalState === "loading") {
      CR.log("scrape empty results", phrase, finalState);
      return { posts: [], error: null, detail: "No results for this phrase." };
    }
    var timed = {
      posts: CR.searchPageState(phrase) === "results" ? CR.parseSearchHits(document) : [],
      error: "timeout",
      detail:
        "Timed out on " +
        location.href +
        " after " +
        lastState +
        " (" +
        document.querySelectorAll(CR.SEL.post).length +
        " posts in the page)."
    };
    CR.log("scrape timeout", timed.detail);
    return timed;
  };

  function waitForStoredResult(id, signal, timeout) {
    return new Promise(function (resolve, reject) {
      var api;
      try {
        api = CR.extensionApi();
        if (!api.runtime || !api.runtime.id) throw new Error("Extension context invalidated.");
      } catch (err) {
        if (CR.noteInvalidated) CR.noteInvalidated(err);
        reject(err);
        return;
      }
      var done = false;
      var timer = null;
      var poll = null;
      function finish(value, isError) {
        if (done) return;
        done = true;
        clearTimeout(timer);
        clearInterval(poll);
        api.storage.onChanged.removeListener(onChange);
        if (signal) signal.removeEventListener("abort", onAbort);
        if (isError) reject(value);
        else resolve(value);
      }
      function onChange(changes, area) {
        if (area !== "local" || !changes["cr:searchResult"]) return;
        var value = changes["cr:searchResult"].newValue;
        if (value && value.id === id) finish(value, false);
      }
      function onAbort() {
        finish(CR.abortError(), true);
      }
      api.storage.onChanged.addListener(onChange);
      poll = setInterval(function () {
        CR.storageGet("cr:searchResult")
          .then(function (data) {
            var value = data["cr:searchResult"];
            if (value && value.id === id) finish(value, false);
          })
          .catch(function () {});
      }, 400);
      timer = setTimeout(function () {
        finish({ id: id, posts: [], error: "timeout" }, false);
      }, timeout);
      if (signal) {
        if (signal.aborted) onAbort();
        else signal.addEventListener("abort", onAbort);
      }
    });
  }

  CR.publishProgress = function publishProgress(state) {
    CR.storageSet({ "cr:progress": state }).catch(function (err) {
      if (CR.noteInvalidated) CR.noteInvalidated(err);
    });
  };

  function raceSignal(promise, signal) {
    if (!signal) return promise;
    return new Promise(function (resolve, reject) {
      var settled = false;
      function finish(fn, value) {
        if (settled) return;
        settled = true;
        fn(value);
      }
      if (signal.aborted) {
        reject(CR.abortError());
        return;
      }
      signal.addEventListener(
        "abort",
        function () {
          finish(reject, CR.abortError());
        },
        { once: true }
      );
      promise.then(
        function (value) {
          finish(resolve, value);
        },
        function (err) {
          finish(reject, err);
        }
      );
    });
  }



  function withTimeout(promise, ms, message) {
    return new Promise(function (resolve, reject) {
      var timer = setTimeout(function () {
        reject(new Error(message));
      }, ms);
      promise.then(
        function (value) {
          clearTimeout(timer);
          resolve(value);
        },
        function (err) {
          clearTimeout(timer);
          reject(err);
        }
      );
    });
  }

  function runtimeSend(message) {
    var runtime;
    try {
      runtime = CR.extensionApi().runtime;
      if (!runtime || !runtime.id) throw new Error("Extension context invalidated.");
    } catch (err) {
      var gone = err instanceof Error ? err : new Error(String(err || "Extension context invalidated."));
      gone.code = "invalidated";
      if (CR.noteInvalidated) CR.noteInvalidated(gone);
      return Promise.reject(gone);
    }
    var sent;
    try {
      sent = runtime.sendMessage(message);
    } catch (err) {
      var failed = err instanceof Error ? err : new Error(String(err));
      failed.code = "invalidated";
      if (CR.noteInvalidated) CR.noteInvalidated(failed);
      return Promise.reject(failed);
    }
    if (!sent || typeof sent.then !== "function") return Promise.resolve(sent);
    return sent.catch(function (err) {
      if (CR.noteInvalidated && CR.noteInvalidated(err)) {
        var marked = err instanceof Error ? err : new Error(String(err));
        marked.code = "invalidated";
        throw marked;
      }
      throw err;
    });
  }

  function askBackground(type, phrase, url, id, signal, timeoutMs) {
    var opening = type === "coolerradar:search-window" ? "search window" : "background tab";
    return withTimeout(
      raceSignal(
        runtimeSend({
          type: type,
          url: url,
          phrase: phrase,
          requestId: id
        }),
        signal
      ),
      timeoutMs || 8000,
      "Search failed: opening a " + opening + " timed out"
    );
  }

  CR.searchPlan = {
    tab: true,
    window: true,
    winner: "",
    consentAsked: false,
    loaded: false
  };

  async function loadSearchPlan() {
    if (CR.searchPlan.loaded) return;
    CR.searchPlan.loaded = true;
    try {
      var data = await CR.storageGet("cr:searchDisabled");
      var saved = data["cr:searchDisabled"] || {};
      if (saved.until && saved.until > Date.now() && saved.tab) {
        CR.searchPlan.tab = false;
        CR.log("search strategy skipped", "background-tab", "stored 24h block; using a search window");
      }
      if (saved.window) {
        delete saved.window;
        await CR.storageSet({ "cr:searchDisabled": saved });
        CR.log("cleared stored window block");
      }
    } catch (err) {
      if (CR.noteInvalidated && CR.noteInvalidated(err)) {
        err.code = "invalidated";
        throw err;
      }
    }
  }

  async function rememberDisabled(name) {
    CR.searchPlan[name] = false;
    var saved = {};
    try {
      var data = await CR.storageGet("cr:searchDisabled");
      saved = data["cr:searchDisabled"] || {};
    } catch (err) {
      if (CR.noteInvalidated && CR.noteInvalidated(err)) {
        err.code = "invalidated";
        throw err;
      }
    }
    saved[name] = true;
    saved.until = Date.now() + 24 * 60 * 60 * 1000;
    try {
      await CR.storageSet({ "cr:searchDisabled": saved });
    } catch (err) {
      if (CR.noteInvalidated && CR.noteInvalidated(err)) {
        err.code = "invalidated";
        throw err;
      }
    }
  }

  function asSearchError(response, step) {
    if (!response) return new Error("Step: " + step + ". Empty response.");
    if (response.error === "login") {
      var login = new Error("Step: " + step + ". " + (response.detail || "The search page is a login page."));
      login.code = "login";
      return login;
    }
    if (response.error === "rate") {
      var rate = new Error("Step: " + step + ". x.com asked to slow down. " + (response.detail || ""));
      rate.code = "rate";
      return rate;
    }
    if (response.error) {
      var failed = new Error(response.detail || "Step: " + step + " failed.");
      failed.code = response.error;
      return failed;
    }
    return null;
  }

  /**
   * Default: SearchTimeline in this page's x.com session.
   * If that fails, a background tab, then a window. Opening either can be blocked
   * by anti-detect browsers. A profile audit can then continue in this tab after consent.
   * A draft check never leaves the composer.
   */
  function emptySearchFailure(error) {
    var text = (error && error.message) || "";
    return /no results for/i.test(text) || /0 posts in the page/i.test(text);
  }

  async function useWindow(phrase, url, signal) {
    var id = CR.uid();
    CR.log("search strategy", "window", phrase);
    try {
      var response = await askBackground("coolerradar:search-window", phrase, url, id, signal, 50000);
      var error = asSearchError(response, "search window");
      if (!error || emptySearchFailure(error)) {
        CR.searchPlan.winner = "window";
        CR.searchPlan.window = true;
        var foundPosts = !error && response ? response.posts || [] : [];
        CR.log("search strategy used", "window", foundPosts.length, error ? "empty" : "ok");
        return { posts: foundPosts, error: null, strategy: "window" };
      }
      if (error.code === "login" || error.code === "rate" || error.code === "invalidated") throw error;
      CR.log("search strategy failed", "window", error.message);
      if (CR.searchPlan.winner === "window") return { posts: [], error: "timeout" };
      return { failed: error };
    } catch (err) {
      if (err && (err.name === "AbortError" || err.code === "login" || err.code === "rate" || err.code === "invalidated")) throw err;
      CR.log("search strategy failed", "window", err && err.message);
      if (CR.searchPlan.winner === "window") return { posts: [], error: "timeout" };
      return { failed: err instanceof Error ? err : new Error(String(err || "Search window failed.")) };
    }
  }

  /**
   * Search x.com the way a person would: the normal search page, opened in a background tab
   * or a small search window, read from the DOM. No private API calls.
   * A profile check can fall back to walking search in this tab (after consent).
   * A draft check never navigates the composer's tab.
   */
  CR.searchPhrase = async function searchPhrase(phrase, signal, options) {
    if (signal && signal.aborted) throw CR.abortError();
    var draft = !!(options && options.draft);
    var onStep = options && options.onStep;
    function step(text) {
      CR.log(text);
      if (typeof onStep === "function") onStep(text);
    }
    await loadSearchPlan();
    var url = CR.searchUrl(phrase, location.origin);
    if (CR.searchPlan.winner === "window") {
      var again = await useWindow(phrase, url, signal);
      if (!again.failed) {
        if (options && options.label) step(options.label);
        return again;
      }
    }
    var id = CR.uid();
    var tabError = null;
    if (CR.searchPlan.tab && CR.searchPlan.winner !== "window") {
      CR.log("search strategy", "background-tab", phrase);
      try {
        var tabResponse = await askBackground("coolerradar:search-tab", phrase, url, id, signal);
        tabError = asSearchError(tabResponse, "background search tab");
        if (!tabError || emptySearchFailure(tabError)) {
          CR.searchPlan.winner = "tab";
          CR.log("search strategy used", "background-tab", ((tabResponse && tabResponse.posts) || []).length);
          if (options && options.label) step(options.label);
          return {
            posts: (!tabError && tabResponse.posts) || [],
            error: (!tabError && tabResponse.error) || null,
            strategy: "background-tab"
          };
        }
        if (tabError.code === "login" || tabError.code === "rate" || tabError.code === "invalidated") throw tabError;
      } catch (err) {
        if (err && (err.name === "AbortError" || err.code === "login" || err.code === "rate" || err.code === "invalidated")) throw err;
        tabError = err;
      }
      CR.log("search strategy failed", "background-tab", tabError && tabError.message);
      if (CR.searchPlan.winner === "tab") return { posts: [], error: "timeout" };
      step("Background tab failed. Trying a search window…");
      await rememberDisabled("tab");
    }
    var windowError = null;
    if (CR.searchPlan.window && CR.searchPlan.winner !== "window") {
      var opened = await useWindow(phrase, url, signal);
      if (!opened.failed) {
        if (options && options.label) step(options.label);
        return opened;
      }
      windowError = opened.failed;
      CR.searchPlan.window = false;
      step((windowError && windowError.message) || "Search window failed.");
    }
    if (draft) {
      throw new Error(
        "Search could not open: this browser blocked both a background tab and a search window. The draft was not changed."
      );
    }
    var blocked = new Error(
      (CR.searchPlan.tab ? "" : "Background tabs are blocked in this browser. ") +
        "Search windows did not return results" +
        (windowError && windowError.message ? " (" + windowError.message + ")" : "") +
        ". This tab can walk through x.com search and return to your profile at the end."
    );
    blocked.code = "needs-consent";
    if (CR.searchPlan.consentAsked) {
      blocked.message = CR.searchPlan.consentMessage || blocked.message;
      throw blocked;
    }
    CR.searchPlan.consentAsked = true;
    CR.searchPlan.consentMessage = blocked.message;
    throw blocked;
  };

  CR.closeSearchWindow = function closeSearchWindow() {
    runtimeSend({ type: "coolerradar:search-done" }).catch(function (err) {
      if (CR.noteInvalidated) CR.noteInvalidated(err);
    });
  };

  var workerClaim = null;
  var workerWaitLog = "";

  CR.startSearchWorker = function startSearchWorker() {
    CR.log("search worker started", location.href);
    CR.renderBanner({
      checked: 0,
      total: 0,
      detail: "CoolerRadar is using this window for x.com search. Keep it open until the check finishes."
    });

    async function tick() {
      var data;
      try {
        data = await CR.storageGet(["cr:searchRequest", "cr:progress"]);
      } catch (err) {
        return;
      }
      var progress = data["cr:progress"];
      if (progress) {
        progress.onCancel = progress.onCancel || CR.requestCancel;
        if (CR.applyProgress) CR.applyProgress(progress);
        else CR.renderBanner(progress);
      }
      var req = data["cr:searchRequest"];
      if (!req || workerClaim === req.id) return;
      var params = new URLSearchParams(location.search);
      var path = location.pathname.replace(/\/+$/, "");
      if (path !== "/search" || !CR.queryMatchesPhrase(params.get("q") || "", req.phrase)) {
        var waitKey = req.id + "|" + path;
        if (workerWaitLog !== waitKey) {
          workerWaitLog = waitKey;
          CR.log("search worker waiting", path, "wanted", req.phrase);
        }
        return;
      }
      CR.log("search worker claimed", req.id, location.href);
      workerClaim = req.id;
      var outcome = await CR.waitAndScrape(req.phrase);
      var latest = await CR.storageGet("cr:searchRequest");
      var current = latest["cr:searchRequest"];
      if (!current || current.id !== req.id) return;
      if (outcome.error === "navigated") {
        workerClaim = null;
        return;
      }
      CR.log("search worker done", req.id, outcome.error || "ok", (outcome.posts || []).length);
      await CR.storageSet({
        "cr:searchResult": {
          id: req.id,
          posts: outcome.posts || [],
          error: outcome.error || null,
          detail: outcome.detail || ""
        }
      });
    }

    try {
      CR.extensionApi().storage.onChanged.addListener(function (changes, area) {
        if (area !== "local") return;
        if (changes["cr:searchRequest"] || changes["cr:progress"]) tick();
      });
    } catch (err) {
      // Storage listeners are required for the search window. The banner stays up.
    }
    setInterval(tick, 700);
    tick();
  };

})();
