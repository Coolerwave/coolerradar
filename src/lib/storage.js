(function () {
  "use strict";
  var CR = globalThis.CR;

  CR.extensionApi = function extensionApi() {
    var browserApi = globalThis.browser;
    var chromeApi = globalThis.chrome;
    if (browserApi && browserApi.storage && browserApi.storage.local) return browserApi;
    if (chromeApi && chromeApi.storage && chromeApi.storage.local) return chromeApi;
    throw new Error("CoolerRadar storage is unavailable.");
  };

  function local() {
    return CR.extensionApi().storage.local;
  }

  function callStorage(method, args) {
    var target = local();
    var direct;
    try {
      direct = target[method].apply(target, args);
    } catch (err) {
      direct = null;
    }
    if (direct && typeof direct.then === "function") return direct;
    return new Promise(function (resolve, reject) {
      target[method].apply(
        target,
        args.concat([
          function (value) {
            var runtime = CR.extensionApi().runtime;
            var lastError = runtime && runtime.lastError;
            if (lastError) reject(new Error(lastError.message));
            else resolve(value);
          }
        ])
      );
    });
  }

  CR.storageGet = function storageGet(keys) {
    return callStorage("get", [keys]);
  };

  CR.storageSet = function storageSet(values) {
    return callStorage("set", [values]);
  };

  CR.storageRemove = function storageRemove(keys) {
    return callStorage("remove", [keys]);
  };

  CR.tabToken = function tabToken() {
    var key = "coolerradar:tab";
    var existing = sessionStorage.getItem(key);
    if (existing) return existing;
    var next = globalThis.crypto && crypto.randomUUID ? crypto.randomUUID() : String(Date.now());
    sessionStorage.setItem(key, next);
    return next;
  };

  CR.jobKey = function jobKey(token) {
    return "cr:job:" + token;
  };

  CR.loadJob = async function loadJob() {
    var token = sessionStorage.getItem("coolerradar:tab");
    if (!token) return null;
    var key = CR.jobKey(token);
    var data = await CR.storageGet(key);
    return data[key] || null;
  };

  CR.saveJob = async function saveJob(job) {
    var token = job.tabToken || CR.tabToken();
    job.tabToken = token;
    job.updatedAt = Date.now();
    var payload = {};
    payload[CR.jobKey(token)] = job;
    await CR.storageSet(payload);
    return job;
  };

  CR.clearJob = async function clearJob(token) {
    var id = token || sessionStorage.getItem("coolerradar:tab");
    if (!id) return;
    await CR.storageRemove(CR.jobKey(id));
  };

  CR.sweepOldJobs = async function sweepOldJobs() {
    var all = await CR.storageGet(null);
    var now = Date.now();
    var doomed = [];
    Object.keys(all || {}).forEach(function (key) {
      if (key.indexOf("cr:job:") !== 0) return;
      var job = all[key];
      if (job && job.updatedAt && now - job.updatedAt > 30 * 60 * 1000) doomed.push(key);
    });
    if (doomed.length) await CR.storageRemove(doomed);
  };

  CR.loadAudits = async function loadAudits() {
    var data = await CR.storageGet("cr:audits");
    var audits = data["cr:audits"];
    if (!audits || audits.version !== 1 || !audits.profiles) {
      return { version: 1, profiles: {} };
    }
    return audits;
  };

  CR.loadAudit = async function loadAudit(handle) {
    var audits = await CR.loadAudits();
    return audits.profiles[String(handle || "").toLowerCase()] || null;
  };

  CR.saveAudit = async function saveAudit(audit) {
    var audits = await CR.loadAudits();
    var handle = String(audit.handle || "").toLowerCase();
    var previous = audits.profiles[handle];
    var summary = audit.summary || CR.summarizeAudit(audit.posts || []);
    var freshIds = CR.newMatchIds(previous && previous.summary ? previous.summary.matchIds : [], summary.matchIds);
    var stored = {
      version: 1,
      handle: audit.handle,
      ownProfile: !!audit.ownProfile,
      checkedAt: audit.checkedAt || Date.now(),
      summary: summary,
      posts: audit.posts || [],
      warnings: audit.warnings || 0,
      partial: !!audit.partial,
      stopReason: audit.partial ? audit.stopReason || "Stopped early." : "",
      breakdown: audit.breakdown || "",
      planned: audit.planned || (audit.summary && audit.summary.checked) || (audit.posts || []).length,
      smallNote: audit.smallNote || CR.smallProfileNote((audit.posts || []).length),
      newMatchIds: previous ? freshIds : []
    };
    audits.profiles[handle] = stored;
    await CR.storageSet({ "cr:audits": audits });
    stored.firstCheck = !previous;
    return stored;
  };
})();
