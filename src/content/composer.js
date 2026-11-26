(function () {
  "use strict";
  var CR = globalThis.CR;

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

  CR.onComposerCheck = async function onComposerCheck(box) {
    var text = (box && (box.innerText || box.textContent)) || "";
    var cleaned = CR.cleanText(text);
    if (cleaned.length < CR.MIN_TEXT_CHARS) {
      CR.renderComposer({ type: "short" });
      return;
    }
    if (CR.busy) {
      CR.renderComposer({ type: "error", message: "A check is already running." });
      return;
    }
    CR.log("draft check", cleaned.length, "chars", location.href);
    CR.busy = true;
    CR.controller = new AbortController();
    var signal = CR.controller.signal;
    try {
      var me = CR.loggedInHandle();
      var cached = null;
      try {
        cached = me ? await CR.loadAudit(me) : null;
      } catch (err) {
        cached = null;
      }
      var ownPosts = (cached && cached.posts) || [];
      var draft = {
        id: "draft",
        handle: me || "",
        createdAt: Date.now(),
        cleaned: cleaned,
        text: text,
        url: null
      };
      var fragments = CR.pickSearchQueries(cleaned, text);
      var hits = [];
      var timeouts = 0;
      if (!fragments.length) {
        var localOnly = CR.classifyPost(draft, [], ownPosts);
        CR.renderComposer({
          type: "results",
          report: Object.assign({}, draft, localOnly),
          draftText: text,
          note: "There wasn't a distinctive phrase to search. Only saved posts from a profile check were compared."
        });
        CR.closeSearchWindow();
        return;
      }
      for (var i = 0; i < fragments.length; i++) {
        if (signal.aborted) throw CR.abortError();
        if (i > 0) {
          var wait = CR.randomDelayMs();
          CR.renderComposer({
            type: "progress",
            checked: i,
            total: fragments.length,
            detail: "Waiting " + Math.max(1, Math.round(wait / 1000)) + " s…",
            onCancel: CR.requestCancel
          });
          await CR.sleep(wait, signal);
        }
        CR.renderComposer({
          type: "progress",
          checked: i,
          total: fragments.length,
          detail: "Search " + (i + 1) + " of " + fragments.length + "…",
          onCancel: CR.requestCancel
        });
        var phraseLabel = "Search " + (i + 1) + " of " + fragments.length + "…";
        var found = await CR.searchPhrase(CR.fragmentQuery(fragments[i]), signal, {
          draft: true,
          label: phraseLabel,
          onStep: function (text) {
            CR.renderComposer({
              type: "progress",
              checked: i,
              total: fragments.length,
              detail: text,
              onCancel: CR.requestCancel
            });
          }
        });
        if (found.error === "timeout") timeouts++;
        mergeHits(hits, found.posts);
      }
      var classified = CR.classifyPost(draft, hits, ownPosts);
      var note = ownPosts.length
        ? timeouts
          ? "At least one search didn't finish, so this can miss a match."
          : ""
        : "No saved profile check yet, so this draft wasn't compared with your older posts. Run a check on your profile once.";
      CR.renderComposer({
        type: "results",
        report: Object.assign({}, draft, classified),
        draftText: text,
        note: note
      });
      } catch (err) {
      if (err && err.name === "AbortError") {
        var pop = document.getElementById("coolerradar-popover");
        if (pop) pop.remove();
      } else {
        CR.renderComposer({
          type: "error",
          message: (err && err.message) || "The check stopped."
        });
      }
    } finally {
      if (CR.closeSearchWindow) CR.closeSearchWindow();
      CR.busy = false;
      CR.controller = null;
    }
  };
})();
