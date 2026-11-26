(function () {
  "use strict";
  var CR = globalThis.CR;

  CR.busy = false;
  CR.currentJob = null;
  CR.controller = null;
  CR.paintGen = 0;

  function mergeHits(list, extra) {
    var seen = new Set(
      list.map(function (hit) {
        return hit && hit.id;
      })
    );
    (extra || []).forEach(function (hit) {
      if (!hit || !hit.id || seen.has(hit.id)) return;
      seen.add(hit.id);
      list.push(hit);
    });
  }

  function bare(post) {
    return {
      id: post.id,
      handle: post.handle,
      url: post.url,
      text: post.text,
      cleaned: post.cleaned,
      createdAt: post.createdAt,
      timeSource: post.timeSource
    };
  }

  function finishPost(post, hits, posts) {
    if (post.unsearched) {
      return Object.assign(bare(post), {
        classification: "unsearched",
        matches: [],
        selfRepeat: null,
        note: "No distinctive phrase to search."
      });
    }
    var own = (posts || []).filter(function (item) {
      return item.id !== post.id;
    });
    var result = CR.classifyPost(
      {
        id: post.id,
        handle: post.handle,
        createdAt: post.createdAt,
        cleaned: post.cleaned,
        text: post.text,
        quotedText: post.quotedText || ""
      },
      hits || [],
      own
    );
    return Object.assign(bare(post), {
      classification: result.classification,
      matches: result.matches,
      selfRepeat: result.selfRepeat
    });
  }

  function auditOutcome(job, signal, err) {
    var checked = (job.reports || []).filter(Boolean).length;
    var planned = (job.posts || []).length || job.total || checked;
    var partial = checked < planned;
    var stopReason = "";
    if (partial) {
      if (signal && signal.aborted) stopReason = "Cancelled.";
      else if (err && err.code === "rate") stopReason = "x.com asked to slow down.";
      else if (err && err.message) stopReason = err.message;
      else if (job.stopReason) stopReason = job.stopReason;
      else stopReason = "Stopped early.";
    }
    return { partial: partial, stopReason: stopReason, planned: planned };
  }

  async function persistAudit(job, partial, stopReason) {
    var reports = (job.reports || []).filter(Boolean);
    var summary = CR.summarizeAudit(reports);
    var payload = {
      handle: job.handle,
      ownProfile: !!job.own,
      checkedAt: Date.now(),
      summary: summary,
      posts: reports,
      warnings: job.warnings || 0,
      partial: !!partial,
      stopReason: partial ? stopReason || job.stopReason || "Stopped early." : "",
      breakdown: job.breakdown || "",
      planned: (job.posts || []).length || job.total || summary.checked || 0,
      smallNote: job.smallNote || ""
    };
    try {
      return await CR.saveAudit(payload);
    } catch (err) {
      payload.newMatchIds = [];
      payload.firstCheck = true;
      payload.cacheError = true;
      return payload;
    }
  }

  function showResults(job, audit) {
    CR.clearBanner();
    CR.renderPanel({
      type: "results",
      handle: job.handle,
      own: !!job.own,
      audit: audit
    });
  }

  function etaLabel(job) {
    var posts = job.posts || [];
    if (!posts.length) return "";
    var phrases = 0;
    var start = job.checked || 0;
    for (var i = start; i < posts.length; i++) {
      var count = (posts[i].fragments || []).length;
      phrases += count || 1;
    }
    if (start < posts.length && job.fragment) phrases = Math.max(0, phrases - job.fragment);
    var seconds = phrases * 5;
    if (seconds < 30) return "";
    return "~" + Math.max(1, Math.round(seconds / 60)) + " min left";
  }

  function paint(job) {
    var onProfile = CR.profileHandleFromLocation() === job.handle;
    var detail = job.detail || "";
    var eta = etaLabel(job);
    if (eta && detail.indexOf("min left") === -1) detail = detail ? detail + " · " + eta : eta;
    var view = {
      type: "progress",
      handle: job.handle,
      own: !!job.own,
      checked: job.checked || 0,
      total: job.total || 0,
      detail: detail,
      onCancel: CR.requestCancel
    };
    CR.progressState = view;
    if (CR.applyProgress) CR.applyProgress(view);
    else if (onProfile) CR.renderPanel(view);
    else CR.renderBanner(view);
    CR.publishProgress({
      type: "progress",
      handle: view.handle,
      own: view.own,
      checked: view.checked,
      total: view.total,
      detail: view.detail
    });
  }

  CR.requestCancel = function requestCancel() {
    if (CR.controller) CR.controller.abort();
    if (CR.busy && CR.currentJob && CR.currentJob.status === "running") {
      CR.currentJob.status = "cancelled";
      if (CR.currentJob.mode === "tab") CR.saveJob(CR.currentJob).catch(function () {});
    }
  };

  CR.dismissPanel = function dismissPanel() {
    CR.suppressPanel = true;
    CR.lastView = null;
    var running = CR.busy;
    if (running) CR.requestCancel();
    var slot = document.getElementById("coolerradar-slot");
    if (slot) slot.remove();
    if (!running && CR.closeSearchWindow) CR.closeSearchWindow();
    if (CR.settings && CR.settings.showProfileButton) {
      CR.suppressPanel = false;
      var handle = CR.profileHandleFromLocation();
      if (handle) CR.showIdle(handle);
    }
  };

  CR.requestProfileCheck = function requestProfileCheck(limit) {
    CR.suppressPanel = false;
    var cap = limit === 10 ? 10 : CR.TARGET_POSTS;
    var handle = CR.profileHandleFromLocation();
    if (!handle) {
      CR.log("check ignored, this tab is not a profile", location.href);
      return { ok: false, reason: "not-profile" };
    }
    var own = CR.isOwnProfile(handle);
    CR.log("check requested", handle, "own", own, "limit", cap, location.href);
    if (!own) {
      CR.renderPanel({
        type: "note",
        handle: handle,
        message: CR.OWN_ONLY_NOTE
      });
      return { ok: false, reason: "not-own" };
    }
    CR.beginAudit({ handle: handle, own: true, mode: "worker", limit: cap });
    return { ok: true };
  };

  CR.showIdle = async function showIdle(handle) {
    if (!CR.settings || !CR.settings.showProfileButton) {
      var hidden = document.getElementById("coolerradar-slot");
      if (hidden) hidden.remove();
      if (CR.lastView && CR.lastView.type === "idle") CR.lastView = null;
      return;
    }
    var gen = ++CR.paintGen;
    var own = CR.isOwnProfile(handle);
    if (!own) {
      // This version checks only your own profile.
      var other = document.getElementById("coolerradar-slot");
      if (other) other.remove();
      if (CR.lastView && CR.lastView.type === "idle") CR.lastView = null;
      return;
    }
    var cached = null;
    try {
      cached = await CR.loadAudit(handle);
    } catch (err) {
      cached = null;
    }
    if (gen !== CR.paintGen) return;
    CR.clearBanner();
    CR.renderPanel({
      type: "idle",
      handle: handle,
      own: own,
      cached: cached,
      onCheck: function (limit) {
        if (CR.busy) return;
        var cap = limit === 10 ? 10 : CR.TARGET_POSTS;
        CR.beginAudit({ handle: handle, own: true, mode: "worker", limit: cap });
      },
      onViewCached: function () {
        if (!cached) return;
        CR.renderPanel({
          type: "results",
          handle: handle,
          own: own,
          audit: cached
        });
      }
    });
  };

  async function pauseJob(job, message) {
    job.status = "paused";
    job.pauseReason = message;
    await CR.saveJob(job);
    var onProfile = CR.profileHandleFromLocation() === job.handle;
    var view = {
      type: "paused",
      handle: job.handle,
      message: message,
      onResume: function () {
        job.status = "running";
        CR.saveJob(job).then(function () {
          CR.driveTab(job);
        });
      },
      onCancel: function () {
        job.status = "cancelled";
        CR.driveTab(job);
      }
    };
    if (onProfile) CR.renderPanel(view);
    else {
      CR.renderBanner({
        checked: job.checked || 0,
        total: job.total || 0,
        detail: message,
        onCancel: view.onCancel
      });
      var banner = document.getElementById("coolerradar-banner");
      if (banner) {
        banner.append(
          CR.h("button", {
            type: "button",
            class: "cr-primary",
            text: "Resume",
            onClick: view.onResume
          })
        );
      }
    }
  }

  async function ensureSearch(phrase) {
    var params = new URLSearchParams(location.search);
    var path = location.pathname.replace(/\/+$/, "");
    if (path === "/search" && CR.queryMatchesPhrase(params.get("q") || "", phrase)) return "here";
    location.assign(CR.searchUrl(phrase, location.origin));
    var start = Date.now();
    while (Date.now() - start < 8000) {
      if (window.__coolerradarUnloading) return "left";
      var now = new URLSearchParams(location.search);
      if (location.pathname.replace(/\/+$/, "") === "/search" && CR.queryMatchesPhrase(now.get("q") || "", phrase)) {
        return "here";
      }
      await CR.sleep(80);
    }
    if (window.__coolerradarUnloading) return "left";
    return "failed";
  }

  async function betweenSearches(job, signal) {
    var wait = CR.randomDelayMs();
    job.detail = "Waiting " + Math.max(1, Math.round(wait / 1000)) + " s…";
    paint(job);
    await CR.sleep(wait, signal);
  }

  CR.driveTab = async function driveTab(job, signal) {
    CR.busy = true;
    CR.currentJob = job;
    if (!signal) {
      CR.controller = CR.controller || new AbortController();
      signal = CR.controller.signal;
    }
    try {
      if (job.status === "show") {
        if (CR.profileHandleFromLocation() === job.handle) {
          var ready = await CR.loadAudit(job.handle);
          await CR.clearJob();
          if (ready) showResults(job, ready);
          else CR.showIdle(job.handle);
          return "shown";
        }
        location.assign(job.profileUrl);
        return "left";
      }
      if (job.status === "paused") {
        await pauseJob(job, job.pauseReason || "Paused.");
        return "paused";
      }

      job.total = (job.posts || []).length;
      while (job.index < job.posts.length && job.status === "running") {
        if (signal.aborted) {
          job.status = "cancelled";
          break;
        }
        var post = job.posts[job.index];
        post.hits = post.hits || [];
        post.fragments = post.fragments || [];
        if (!post.fragments.length) {
          job.reports[job.index] = finishPost(Object.assign({ unsearched: true }, post), [], job.posts);
          job.index++;
          job.fragment = 0;
          job.checked = job.index;
          job.detail = "Skipped a post with no distinctive phrase.";
          await CR.saveJob(job);
          paint(job);
          continue;
        }
        while (job.fragment < post.fragments.length && job.status === "running") {
          var phrase = CR.fragmentQuery(post.fragments[job.fragment]);
          job.detail = "Search " + (job.fragment + 1) + " of " + post.fragments.length + "…";
          paint(job);
          var place = await ensureSearch(phrase);
          if (place === "left") return "left";
          if (place !== "here") {
            job.warnings++;
            job.fragment++;
            await CR.saveJob(job);
            continue;
          }
          var scraped = await CR.waitAndScrape(phrase);
          if (scraped.error === "login" || scraped.error === "rate") {
            await pauseJob(
              job,
              scraped.error === "login"
                ? "Log in to x.com, then click Resume."
                : "x.com asked to slow down. Wait a few minutes, then click Resume."
            );
            return "paused";
          }
          if (scraped.error === "timeout") job.warnings++;
          mergeHits(post.hits, scraped.posts || []);
          job.fragment++;
          await CR.saveJob(job);
          var more =
            job.fragment < post.fragments.length || job.index < job.posts.length - 1;
          if (more && job.status === "running") await betweenSearches(job, signal);
        }
        if (job.status !== "running") break;
        job.reports[job.index] = finishPost(post, post.hits, job.posts);
        job.index++;
        job.fragment = 0;
        job.checked = job.index;
        job.detail = "";
        await CR.saveJob(job);
        paint(job);
      }

      var endedTab = auditOutcome(job, signal, null);
      var partial = job.status !== "running" && endedTab.partial;
      job.stopReason = partial ? (job.status === "cancelled" ? "Cancelled." : endedTab.stopReason) : "";
      var hasReports = (job.reports || []).some(Boolean);
      if (!hasReports) {
        await CR.clearJob();
        if (CR.profileHandleFromLocation() !== job.handle) {
          location.assign(job.profileUrl);
          return "left";
        }
        CR.showIdle(job.handle);
        return "empty";
      }
      await persistAudit(job, partial, job.stopReason);
      job.status = "show";
      await CR.saveJob(job);
      if (CR.profileHandleFromLocation() !== job.handle) {
        location.assign(job.profileUrl);
        return "left";
      }
      var audit = await CR.loadAudit(job.handle);
      await CR.clearJob();
      showResults(job, audit);
      return "done";
    } catch (err) {
      if (err && err.name === "AbortError") {
        job.status = "cancelled";
        if ((job.reports || []).some(Boolean)) {
          var cancelled = auditOutcome(job, signal, null);
          await persistAudit(job, cancelled.partial, cancelled.partial ? "Cancelled." : "");
          job.status = "show";
          await CR.saveJob(job);
        } else {
          await CR.clearJob();
          if (CR.profileHandleFromLocation() === job.handle) CR.showIdle(job.handle);
          else location.assign(job.profileUrl);
          return "cancelled";
        }
        if (CR.profileHandleFromLocation() !== job.handle) {
          location.assign(job.profileUrl);
          return "left";
        }
        var partialAudit = await CR.loadAudit(job.handle);
        await CR.clearJob();
        showResults(job, partialAudit);
        return "cancelled";
      }
      throw err;
    } finally {
      if (!window.__coolerradarUnloading) CR.busy = false;
    }
  };

  async function runWorker(job, signal) {
    var searches = 0;
    for (var i = 0; i < job.posts.length; i++) {
      if (signal.aborted) break;
      var post = job.posts[i];
      if (!post.fragments.length) {
        job.reports[i] = finishPost(Object.assign({ unsearched: true }, post), [], job.posts);
        job.checked = i + 1;
        job.detail = "Skipped a post with no distinctive phrase.";
        paint(job);
        continue;
      }
      post.hits = [];
      for (var f = 0; f < post.fragments.length; f++) {
        if (signal.aborted) break;
        if (searches > 0) await betweenSearches(job, signal);
        var phraseLabel = "Search " + (f + 1) + " of " + post.fragments.length + "…";
        job.detail = phraseLabel;
        paint(job);
        CR.log("audit search", i + 1, "of", job.posts.length, "query", f + 1, CR.fragmentQuery(post.fragments[f]));
        job.index = i;
        job.fragment = f;
        var found;
        try {
          found = await CR.searchPhrase(CR.fragmentQuery(post.fragments[f]), signal, {
            draft: false,
            label: phraseLabel,
            onStep: function (text) {
              job.detail = text;
              paint(job);
            }
          });
        } catch (err) {
          if (err && err.code === "needs-consent") {
            job.mode = "tab";
            job.status = "paused";
            job.pauseReason = err.message;
            await CR.saveJob(job);
            CR.renderPanel({
              type: "paused",
              handle: job.handle,
              message: err.message,
              onResume: function () {
                job.status = "running";
                CR.saveJob(job).then(function () {
                  CR.driveTab(job);
                });
              },
              onCancel: function () {
                CR.dismissPanel();
              }
            });
            return;
          }
          throw err;
        }
        if (found.error === "timeout") job.warnings++;
        mergeHits(post.hits, found.posts);
        searches++;
      }
      if (signal.aborted) break;
      job.reports[i] = finishPost(post, post.hits, job.posts);
      job.checked = i + 1;
      job.detail = "";
      paint(job);
    }
    CR.closeSearchWindow();
    job.status = signal.aborted ? "cancelled" : "done";
    if ((job.reports || []).some(Boolean)) {
      var ended = auditOutcome(job, signal, null);
      var saved = await persistAudit(job, ended.partial, ended.stopReason);
      showResults(job, saved);
    } else {
      CR.showIdle(job.handle);
    }
  }

  CR.beginAudit = async function beginAudit(opts) {
    if (CR.busy) return;
    CR.suppressPanel = false;
    CR.busy = true;
    CR.controller = new AbortController();
    var signal = CR.controller.signal;
    var job = {
      handle: opts.handle,
      own: !!opts.own,
      mode: opts.mode || "worker",
      status: "running",
      profileUrl: location.origin + "/" + opts.handle,
      reports: [],
      warnings: 0,
      checked: 0,
      total: 0,
      detail: "Loading posts…",
      index: 0,
      fragment: 0,
      posts: []
    };
    CR.currentJob = job;
    if (CR.searchPlan) {
      CR.searchPlan.consentAsked = false;
      CR.searchPlan.winner = "";
      CR.searchPlan.window = true;
      CR.searchPlan.loaded = false;
    }
    try {
      var session = CR.inspectSession();
      var decision = CR.decideSession(session);
      CR.log("profile check", opts.handle, "own", !!opts.own, "mode", job.mode);
      CR.log("session", decision.state, decision.reason, CR.sessionSummary(session));
      var block = CR.loginBlockMessage(session);
      if (block) {
        var login = new Error(block);
        login.code = "login";
        throw login;
      }
      paint(job);
      var cap = opts.limit === 10 ? 10 : CR.TARGET_POSTS;
      job.limit = cap;
      var posts = await CR.collectProfilePosts(opts.handle, signal, function (count) {
        job.detail = count ? "Loading posts… " + count + " ready" : "Loading posts…";
        paint(job);
      }, cap);
      CR.log("collected posts", posts.length, "for", opts.handle, posts.stats, CR.collectionBreakdown(posts.stats));
      job.posts = posts.map(function (post) {
        return Object.assign({}, post, {
          fragments: CR.pickSearchQueries(post.cleaned, post.text),
          hits: []
        });
      });
      job.total = job.posts.length;
      job.checked = 0;
      if (!job.posts.length) {
        CR.closeSearchWindow();
        CR.renderPanel({
          type: "note",
          handle: job.handle,
          message:
            "Nothing long enough to check. " +
            (CR.collectionBreakdown(posts.stats) ? CR.collectionBreakdown(posts.stats) + ". " : "") +
            CR.describeCollection(posts.stats) +
            CR.formatDomDiagnostic(posts.diagnostic)
        });
        return;
      }
      job.breakdown = CR.collectionBreakdown(posts.stats);
      job.smallNote = job.posts.length < cap ? CR.smallProfileNote(job.posts.length) : "";
      if (job.mode === "tab") {
        job.detail = "Pop-ups are blocked, so CoolerRadar will run searches in this tab. Stay here until it finishes.";
        await CR.saveJob(job);
        paint(job);
        await CR.driveTab(job, signal);
        return;
      }
      await runWorker(job, signal);
    } catch (err) {
      CR.closeSearchWindow();
      if (err && (err.code === "invalidated" || (CR.noteInvalidated && CR.noteInvalidated(err)))) return;
      if (err && err.name === "AbortError") {
        if ((job.reports || []).some(Boolean)) {
          var cancelled = auditOutcome(job, signal, err);
          var partial = await persistAudit(job, cancelled.partial, cancelled.stopReason);
          showResults(job, partial);
        } else {
          CR.showIdle(opts.handle);
        }
        return;
      }
      if (job.reports && job.reports.filter(Boolean).length) {
        var failed = auditOutcome(job, signal, err);
        var soFar = await persistAudit(job, failed.partial, failed.stopReason);
        showResults(job, soFar);
        return;
      }
      CR.clearBanner();
      CR.renderPanel({
        type: "error",
        handle: opts.handle,
        message: (err && err.message) || "The check stopped.",
        onBack: function () {
          CR.showIdle(opts.handle);
        }
      });
    } finally {
      if (!window.__coolerradarUnloading) {
        CR.busy = false;
        CR.controller = null;
      }
    }
  };

  CR.resumeJobIfAny = async function resumeJobIfAny() {
    if (window.name === "coolerradar-search") return false;
    var job = null;
    try {
      job = await CR.loadJob();
    } catch (err) {
      return false;
    }
    if (!job || job.mode !== "tab") return false;
    if (job.status === "running" || job.status === "show") {
      await CR.driveTab(job);
      return true;
    }
    if (job.status === "paused") {
      var visible = document.getElementById("coolerradar-banner") || document.getElementById("coolerradar-slot");
      if (!visible) await CR.driveTab(job);
      return true;
    }
    return false;
  };
})();
