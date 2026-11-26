(function () {
  "use strict";
  var CR = globalThis.CR;

  CR.profileHandleFromLocation = function profileHandleFromLocation(loc) {
    var current = loc || location;
    return CR.profileHandleFromPath(current.pathname);
  };

  CR.loggedInHandle = function loggedInHandle() {
    var link = document.querySelector(CR.SEL.profileNavLink);
    var href = link && (link.getAttribute("href") || link.href);
    if (!href) return null;
    var path = href;
    try {
      path = new URL(href, location.origin).pathname;
    } catch (err) {
      path = href;
    }
    var match = String(path).match(/^\/([A-Za-z0-9_]{1,15})\/?$/);
    if (!match) return null;
    if (CR.RESERVED_PATHS[match[1].toLowerCase()]) return null;
    return match[1];
  };

  CR.inspectSession = function inspectSession() {
    var path = location.pathname.replace(/\/+$/, "") || "/";
    var profileLink = document.querySelector(CR.SEL.profileNavLink);
    var cookie = "";
    try {
      cookie = document.cookie || "";
    } catch (err) {
      cookie = "";
    }
    return {
      path: path,
      href: location.href,
      onLoginUrl: path === "/login" || path === "/i/flow/login" || path.indexOf("/i/flow/login/") === 0,
      accountSwitcher: !!document.querySelector(CR.SEL.accountSwitcher),
      sidePostButton: !!document.querySelector(CR.SEL.sidePostButton),
      profileNav: !!profileLink,
      profileNavHref: profileLink ? profileLink.getAttribute("href") || "" : "",
      homeNav: !!document.querySelector(CR.SEL.homeNav),
      editProfile: !!document.querySelector(CR.SEL.editProfile),
      composeLink: !!document.querySelector('a[href="/compose/post"], a[href="/compose/tweet"]'),
      tweets: CR.findTimelinePosts(document).length,
      loginButton: !!document.querySelector('[data-testid="loginButton"]'),
      cookieTwid: /(?:^|;\s*)twid=/.test(cookie)
    };
  };

  CR.isLoggedIn = function isLoggedIn() {
    var decision = CR.decideSession(CR.inspectSession());
    return decision.state === "logged-in";
  };

  function readTwidId() {
    var cookie = "";
    try {
      cookie = document.cookie || "";
    } catch (err) {
      return "";
    }
    var match = cookie.match(/(?:^|;\s*)twid=([^;]+)/);
    if (!match) return "";
    var value = "";
    try {
      value = decodeURIComponent(match[1]);
    } catch (err) {
      value = match[1];
    }
    var id = value.match(/u=(\d+)/);
    return id ? id[1] : "";
  }

  function profileHeaderHtml() {
    var column = document.querySelector(CR.SEL.primaryColumn);
    if (!column) return "";
    var clone = column.cloneNode(true);
    clone.querySelectorAll("article, [data-testid='cellInnerDiv']").forEach(function (node) {
      node.remove();
    });
    return clone.innerHTML || "";
  }

  function isSettingsProfileHref(href) {
    if (!href) return false;
    var path = href;
    try {
      path = new URL(href, location.origin).pathname;
    } catch (err) {
      path = href;
    }
    return /\/settings\/profile\/?$/.test(path);
  }

  CR.collectOwnership = function collectOwnership(pageHandle) {
    var editProfileButton = !!document.querySelector(CR.SEL.editProfile);
    var settingsProfileLink = false;
    var editProfileText = false;
    var root = document.querySelector(CR.SEL.primaryColumn) || document.body;
    var controls = root ? root.querySelectorAll("a, button, [role='link'], [role='button']") : [];
    for (var i = 0; i < controls.length; i++) {
      var el = controls[i];
      if (el.closest && (el.closest("article") || el.closest("[data-testid='cellInnerDiv']"))) continue;
      var href = el.getAttribute("href") || "";
      if (isSettingsProfileHref(href)) settingsProfileLink = true;
      var label = (el.innerText || el.textContent || "").replace(/\s+/g, " ").trim();
      var aria = el.getAttribute("aria-label") || "";
      if (label === "Edit profile" || aria === "Edit profile") editProfileText = true;
    }
    var twid = readTwidId();
    var header = twid ? profileHeaderHtml() : "";
    return {
      pageHandle: pageHandle || "",
      editProfileButton: editProfileButton,
      settingsProfileLink: settingsProfileLink,
      editProfileText: editProfileText,
      navHandle: CR.loggedInHandle() || "",
      twidPresent: !!twid,
      twidMatchesProfile: !!(twid && header.indexOf(twid) !== -1)
    };
  };

  CR.isOwnProfile = function isOwnProfile(handle) {
    var signals = CR.collectOwnership(handle);
    var decision = CR.decideOwnership(signals);
    CR.log("ownership", decision.own ? "own" : "other", decision.reason);
    return decision.own;
  };

  CR.detectReply = function detectReply(article) {
    if (!article || !article.querySelectorAll) return false;
    var nodes = article.querySelectorAll("div, span, a");
    for (var i = 0; i < nodes.length; i++) {
      var el = nodes[i];
      if (el.closest && (el.closest(CR.SEL.postText) || el.closest(CR.SEL.quote))) continue;
      if (
        el.closest &&
        (el.closest("[data-testid='reply']") ||
          el.closest("[data-testid='retweet']") ||
          el.closest("[data-testid='like']") ||
          el.closest("[data-testid='unlike']"))
      ) {
        continue;
      }
      var direct = "";
      for (var c = 0; c < el.childNodes.length; c++) {
        if (el.childNodes[c].nodeType === 3) direct += el.childNodes[c].textContent || "";
      }
      if (CR.textLooksLikeReplyContext(direct)) return true;
    }
    return false;
  };

  function insideNestedArticle(node, root) {
    var parent = node && node.parentElement;
    while (parent && parent !== root) {
      if (parent.tagName === "ARTICLE") return true;
      parent = parent.parentElement;
    }
    return false;
  }

  function bestStatusLink(article) {
    var best = null;
    var bestScore = -1;
    article.querySelectorAll('a[href*="/status/"]').forEach(function (link) {
      if (insideNestedArticle(link, article)) return;
      var href = link.getAttribute("href") || "";
      var score = CR.statusLinkScore(href);
      if (score > bestScore) {
        bestScore = score;
        best = href;
      }
    });
    return best || "";
  }

  function authorFromProfileLink(article) {
    var links = article.querySelectorAll("a[href]");
    for (var i = 0; i < links.length; i++) {
      if (insideNestedArticle(links[i], article)) continue;
      var href = links[i].getAttribute("href") || "";
      var path = href;
      try {
        path = new URL(href, "https://x.com").pathname;
      } catch (err) {
        path = href;
      }
      var handle = CR.profileHandleFromPath(path);
      if (handle) return handle;
    }
    return "";
  }

  function elementText(el) {
    return ((el && (el.textContent || el.innerText)) || "").replace(/\s+/g, " ").trim();
  }

  function bodyText(el) {
    return elementText(el)
      .replace(/\s*show more\s*$/i, "")
      .trim();
  }

  /**
   * A quoted post sits inside the outer post as a clickable card, not as a nested <article>.
   * Its text block must not be glued onto the outer post's text.
   */
  function insideQuoteCard(node, article) {
    if (!node || !node.closest) return false;
    var quote = node.closest(CR.SEL.quote);
    if (quote && article.contains(quote) && quote !== article) return true;
    var card = node.closest('div[role="link"]');
    return !!(card && card !== article && article.contains(card));
  }

  /**
   * The post's own text is the first text block. Any later block belongs to a quoted post
   * (X renders one text block per post), so it is kept apart as quotedText.
   */
  function splitBlocks(blocks, strategy) {
    var list = blocks.filter(Boolean);
    if (!list.length) return null;
    return {
      text: list[0].trim(),
      quotedText: list.slice(1).join("\n").trim(),
      textStrategy: strategy
    };
  }

  function extractPostText(article) {
    var nodes = article.querySelectorAll(CR.SEL.postText);
    var fromTestId = [];
    var quotedTestId = [];
    nodes.forEach(function (node) {
      if (insideNestedArticle(node, article)) return;
      if (insideQuoteCard(node, article)) quotedTestId.push(bodyText(node));
      else fromTestId.push(bodyText(node));
    });
    var byTestId = splitBlocks(fromTestId.concat(quotedTestId), "tweetText");
    if (byTestId) return byTestId;

    var langs = [];
    var quotedLangs = [];
    article.querySelectorAll("[lang]").forEach(function (node) {
      if (insideNestedArticle(node, article)) return;
      if (node.querySelector && node.querySelector("[lang]")) return;
      if (insideQuoteCard(node, article)) quotedLangs.push(bodyText(node));
      else langs.push(bodyText(node));
    });
    langs = langs.filter(Boolean);
    var byLang = splitBlocks(langs.concat(quotedLangs.filter(Boolean)), "lang");
    if (byLang) return byLang;

    var best = "";
    article.querySelectorAll("div, span").forEach(function (node) {
      if (insideNestedArticle(node, article)) return;
      if (node.closest && node.closest("a")) return;
      var aria = node.getAttribute("aria-label") || "";
      if (/reply|repost|like|bookmark|share|views/i.test(aria)) return;
      if (node.querySelector("div, p")) return;
      var value = elementText(node);
      if (value.length < 40) return;
      if (/^(pinned|replying to)\b/i.test(value)) return;
      if (value.length > best.length) best = value;
    });
    return { text: best, textStrategy: best ? "longest" : "none" };
  }

  function headerFlags(article) {
    var socialEl = article.querySelector(CR.SEL.socialContext);
    var social = socialEl && !insideNestedArticle(socialEl, article) ? elementText(socialEl) : "";
    var lines = [];
    article.querySelectorAll("div, span, a").forEach(function (node) {
      if (insideNestedArticle(node, article)) return;
      if (node.closest && node.closest("[lang], [data-testid='tweetText']")) return;
      if (node.querySelector && node.querySelector("[lang], [data-testid='tweetText']")) return;
      var value = elementText(node);
      if (!value || value.length > 80) return;
      if (node.querySelector && node.querySelector("div, span") && node.tagName !== "A") return;
      lines.push(value);
    });
    return {
      social: (social || lines.join(" ")).slice(0, 180),
      isRepost: CR.socialContextIsRepost(social) || lines.some(CR.socialContextIsRepost),
      isReply: CR.textLooksLikeReplyContext(social) || lines.some(CR.textLooksLikeReplyContext)
    };
  }

  CR.parseArticle = function parseArticle(article) {
    if (!article || !article.querySelector) return null;
    var href = bestStatusLink(article);
    var status = CR.statusFromHref(href);
    if (!status) return null;
    var extracted = extractPostText(article);
    var flags = headerFlags(article);
    var handle = status.handle || authorFromProfileLink(article);
    var createdAt = null;
    try {
      createdAt = CR.snowflakeToMs(status.id);
    } catch (err) {
      createdAt = null;
    }
    return {
      id: status.id,
      handle: handle,
      authorAssumed: !status.handle && !!handle,
      text: extracted.text,
      quotedText: extracted.quotedText || "",
      textStrategy: extracted.textStrategy,
      cleaned: CR.cleanText(extracted.text),
      url: handle ? "https://x.com/" + handle + "/status/" + status.id : "https://x.com/i/status/" + status.id,
      createdAt: createdAt,
      timeSource: createdAt == null ? null : "snowflake",
      isRepost: flags.isRepost,
      isReply: flags.isReply || CR.detectReply(article),
      socialContext: flags.social
    };
  };

  CR.parseSearchHits = function parseSearchHits(root) {
    var scope = root || document;
    var hits = [];
    var seen = new Set();
    CR.findTimelinePosts(scope).forEach(function (article) {
      var quoteEl = article.querySelector(CR.SEL.quote);
      var main = CR.parseArticle(article);
      var quoted = quoteEl ? CR.parseArticle(quoteEl) : null;
      [main, quoted].forEach(function (hit) {
        if (!hit || seen.has(hit.id)) return;
        seen.add(hit.id);
        hits.push(hit);
      });
    });
    return hits;
  };

  CR.expandShowMore = function expandShowMore(scope) {
    var root = scope || document;
    try {
      root.querySelectorAll("article button, article [role='button'], article span").forEach(function (node) {
        if (!node || node.tagName === "A" || (node.closest && node.closest("a"))) return;
        if (node.querySelector && node.querySelector("a, article")) return;
        if (node.children && node.children.length && node.tagName !== "BUTTON" && node.getAttribute("role") !== "button") return;
        var label = (node.textContent || "").replace(/\s+/g, " ").trim();
        if (!/^show more$/i.test(label)) return;
        node.click();
      });
    } catch (err) {
      // Expanding long posts is best-effort. Anchors are left alone so the profile stays put.
    }
  };

  /**
   * Stop only after several rounds where the scroll position did not change
   * and no new posts appeared. A single bump of the window is not enough.
   */
  CR.collectionStop = function collectionStop(state) {
    var kept = state.kept || 0;
    var cap = state.cap || 0;
    var scrolls = state.scrolls || 0;
    var stuck = state.stuck || 0;
    if (cap && kept >= cap) return "cap";
    if (scrolls >= 30) return "max-scrolls";
    if (stuck >= 6) return "scroll-did-not-move";
    return "";
  };

  CR.pickScrollContainer = function pickScrollContainer(candidates) {
    var list = candidates || [];
    for (var i = 0; i < list.length; i++) {
      var item = list[i];
      var oy = item && item.overflowY;
      if ((oy === "auto" || oy === "scroll") && item.scrollHeight > item.clientHeight + 20) return item.name;
    }
    return "scrollingElement";
  };

  function overflowYOf(node) {
    try {
      var style = window.getComputedStyle(node);
      return (style && (style.overflowY || style.overflow)) || "";
    } catch (err) {
      return "";
    }
  }

  function describeScroller(node) {
    if (!node) return "none";
    var root = document.scrollingElement || document.documentElement;
    if (node === root || node === document.documentElement) return "scrollingElement";
    if (node === document.body) return "body";
    var testid = node.getAttribute && node.getAttribute("data-testid");
    var id = node.id ? "#" + node.id : "";
    return String(node.tagName || "node").toLowerCase() + id + (testid ? "[data-testid=" + testid + "]" : "");
  }

  function readScrollTop(node) {
    if (!node) return 0;
    var root = document.scrollingElement || document.documentElement;
    if (node === root || node === document.documentElement || node === document.body) {
      return Math.round(window.scrollY || node.scrollTop || 0);
    }
    return Math.round(node.scrollTop || 0);
  }

  CR.findScrollContainer = function findScrollContainer() {
    var articles = CR.findTimelinePosts(document);
    var start =
      (articles.length && articles[articles.length - 1]) ||
      document.querySelector(CR.SEL.primaryColumn) ||
      document.querySelector(CR.SEL.cell) ||
      document.body;
    var node = start;
    var candidates = [];
    while (node && node !== document.documentElement) {
      candidates.push({
        name: describeScroller(node),
        overflowY: overflowYOf(node),
        scrollHeight: node.scrollHeight || 0,
        clientHeight: node.clientHeight || 0,
        node: node
      });
      node = node.parentElement;
    }
    var root = document.scrollingElement || document.documentElement;
    var picked = CR.pickScrollContainer(candidates);
    if (picked === "scrollingElement") return root;
    for (var i = 0; i < candidates.length; i++) {
      if (candidates[i].name === picked) return candidates[i].node;
    }
    return root;
  };

  function dispatchWheel(node, delta) {
    try {
      node.dispatchEvent(
        new WheelEvent("wheel", { deltaY: delta, bubbles: true, cancelable: true, view: window })
      );
    } catch (err) {
      try {
        var wheel = document.createEvent("Event");
        wheel.initEvent("wheel", true, true);
        node.dispatchEvent(wheel);
      } catch (ignore) {
        // Some documents reject synthetic wheels.
      }
    }
    try {
      node.dispatchEvent(new Event("scroll", { bubbles: true }));
    } catch (err) {
      // Ignore.
    }
    try {
      window.dispatchEvent(new Event("scroll"));
    } catch (err) {
      // Ignore.
    }
  }

  CR.nudgeTimeline = function nudgeTimeline() {
    var container = CR.findScrollContainer();
    var before = readScrollTop(container);
    var articles = CR.findTimelinePosts(document);
    var last = articles[articles.length - 1];
    if (last && last.scrollIntoView) {
      try {
        last.scrollIntoView({ block: "end", inline: "nearest" });
      } catch (err) {
        try {
          last.scrollIntoView(false);
        } catch (ignore) {
          // Some embedded views refuse programmatic scroll.
        }
      }
    }
    var delta = Math.round((window.innerHeight || 800) * 0.9);
    var afterView = readScrollTop(container);
    if (afterView < before + 40) {
      try {
        window.scrollBy(0, delta);
      } catch (err) {
        // Ignore.
      }
      var root = document.scrollingElement || document.documentElement;
      if (root) root.scrollTop = (root.scrollTop || 0) + delta;
      if (container && container !== root) container.scrollTop = (container.scrollTop || 0) + delta;
      dispatchWheel(container || root || document, delta);
    }
    var after = readScrollTop(container);
    return {
      target: describeScroller(container),
      before: before,
      after: after,
      moved: after >= before + 40
    };
  };

  function waitForNewPosts(seen, signal) {
    return new Promise(function (resolve) {
      var finished = false;
      var observer = null;
      var timer = null;
      function finish() {
        if (finished) return;
        finished = true;
        if (observer) observer.disconnect();
        if (timer) clearTimeout(timer);
        if (signal) signal.removeEventListener("abort", finish);
        resolve();
      }
      function arrived() {
        var posts = CR.findTimelinePosts(document);
        for (var i = 0; i < posts.length; i++) {
          var parsed = CR.parseArticle(posts[i]);
          if (parsed && parsed.id && !seen.has(parsed.id)) return true;
        }
        return false;
      }
      if (arrived()) {
        resolve();
        return;
      }
      var root = document.body || document.documentElement;
      if (root && typeof MutationObserver === "function") {
        observer = new MutationObserver(function () {
          if (arrived()) finish();
        });
        try {
          observer.observe(root, { childList: true, subtree: true });
        } catch (err) {
          observer = null;
        }
      }
      timer = setTimeout(finish, 4000);
      if (signal) {
        if (signal.aborted) finish();
        else signal.addEventListener("abort", finish);
      }
    });
  }

  CR.collectProfilePosts = async function collectProfilePosts(handle, signal, onCount, limit) {
    var cap = limit === 10 ? 10 : CR.TARGET_POSTS;
    var gqlNote = "";
    var savedRoot = document.scrollingElement || document.documentElement;
    var savedY = window.scrollY || 0;
    var savedTop = savedRoot ? savedRoot.scrollTop || 0 : 0;
    var savedInner = CR.findScrollContainer();
    var savedInnerTop = savedInner ? savedInner.scrollTop || 0 : 0;
    var eligible = new Map();
    var seen = new Map();
    var visited = new WeakSet();
    var tally = {
      seen: 0,
      kept: 0,
      reply: 0,
      repost: 0,
      "too-short": 0,
      "other-author": 0,
      "no-time": 0,
      "no-id": 0,
      unparsed: 0
    };
    CR.log("dom start", CR.formatDomDiagnostic(CR.domDiagnostic(document)));
    var stuck = 0;
    var scrolls = 0;
    CR.scrollRounds = [];
    var stopReason = "";
    try {
      while (!stopReason) {
        if (signal && signal.aborted) throw CR.abortError();
        var beforeSeen = seen.size;
        var articlesNow = CR.findTimelinePosts(document);
        articlesNow.forEach(function (article) {
          var parsed = CR.parseArticle(article);
          if (!parsed) {
            if (visited.has(article)) return;
            visited.add(article);
            tally.unparsed++;
            tally.seen++;
            return;
          }
          if (seen.has(parsed.id)) {
            visited.add(article);
            return;
          }
          if (!parsed.handle && !parsed.isRepost) {
            parsed.handle = handle;
            parsed.authorAssumed = true;
            parsed.url = "https://x.com/" + handle + "/status/" + parsed.id;
          }
          var reason = CR.auditSkipReason(parsed, handle);
          visited.add(article);
          seen.set(parsed.id, reason || "kept");
          tally.seen++;
          if (reason) {
            if (tally[reason] == null) tally[reason] = 0;
            tally[reason]++;
          } else {
            tally.kept++;
            eligible.set(parsed.id, parsed);
          }
          CR.log(
            "collect:",
            parsed.id,
            "author",
            parsed.handle || "",
            "skippedReason",
            reason || "kept",
            "cleanedLength",
            (parsed.cleaned || "").length,
            "text",
            parsed.textStrategy || "",
            "social",
            parsed.socialContext || ""
          );
        });
        if (onCount) onCount(eligible.size);
        stopReason = CR.collectionStop({
          kept: eligible.size,
          cap: cap,
          scrolls: scrolls,
          stuck: stuck
        });
        if (stopReason) break;
        CR.expandShowMore(document);
        var nudge = CR.nudgeTimeline();
        var roundLine =
          "scroll round " +
          (scrolls + 1) +
          " target=" +
          nudge.target +
          " top " +
          nudge.before +
          "->" +
          nudge.after;
        CR.scrollRounds.push(roundLine);
        if (CR.scrollRounds.length > 6) CR.scrollRounds.shift();
        CR.log(roundLine);
        await waitForNewPosts(seen, signal);
        scrolls++;
        var grew = false;
        CR.findTimelinePosts(document).forEach(function (article) {
          var parsed = CR.parseArticle(article);
          if (parsed && parsed.id && !seen.has(parsed.id)) grew = true;
        });
        if (grew || nudge.moved) stuck = 0;
        else stuck++;
        stopReason = CR.collectionStop({
          kept: eligible.size,
          cap: cap,
          scrolls: scrolls,
          stuck: stuck
        });
      }
      CR.findTimelinePosts(document).forEach(function (article) {
        if (visited.has(article) || CR.parseArticle(article)) return;
        tally.unparsed++;
        tally.seen++;
        CR.log("collect:", "?", "author", "", "skippedReason", "unparsed", "cleanedLength", 0);
      });
      var diagnostic = CR.domDiagnostic(document);
      var list = Array.from(eligible.values()).slice(0, cap);
      list.stats = tally;
      list.diagnostic = diagnostic;
      var articlesLeft = CR.findTimelinePosts(document).length;
      var collectLine =
        "collect stop: " +
        (stopReason || "done") +
        " articles=" +
        articlesLeft +
        " seen=" +
        tally.seen +
        " kept=" +
        list.length +
        " scrolls=" +
        scrolls +
        " stuck=" +
        stuck;
      CR.collectLog = gqlNote ? gqlNote + "\n" + collectLine : collectLine;
      CR.log(collectLine);
      CR.log("dom", CR.formatDomDiagnostic(diagnostic));
      CR.log("collect summary", CR.describeCollection(tally), "kept", list.length, "scrolls", scrolls);
      return list;
    } finally {
      try {
        window.scrollTo(0, savedY);
      } catch (err) {
        // Restoring scroll is optional.
      }
      if (savedRoot) {
        try {
          savedRoot.scrollTop = savedTop;
        } catch (err) {
          // Ignore.
        }
      }
      if (savedInner && savedInner !== savedRoot) {
        try {
          savedInner.scrollTop = savedInnerTop;
        } catch (err) {
          // Ignore.
        }
      }
    }
  };

  CR.evaluateTimeline = function evaluateTimeline(doc, handle) {
    var eligible = [];
    var tally = {
      seen: 0,
      kept: 0,
      reply: 0,
      repost: 0,
      "too-short": 0,
      "other-author": 0,
      "no-time": 0,
      "no-id": 0,
      unparsed: 0
    };
    CR.findTimelinePosts(doc).forEach(function (article) {
      var parsed = CR.parseArticle(article);
      if (!parsed) {
        tally.unparsed++;
        tally.seen++;
        return;
      }
      if (!parsed.handle && !parsed.isRepost) {
        parsed.handle = handle;
        parsed.authorAssumed = true;
        parsed.url = "https://x.com/" + handle + "/status/" + parsed.id;
      }
      var reason = CR.auditSkipReason(parsed, handle);
      tally.seen++;
      if (reason) tally[reason] = (tally[reason] || 0) + 1;
      else {
        tally.kept++;
        eligible.push(parsed);
      }
    });
    return { posts: eligible, stats: tally, diagnostic: CR.domDiagnostic(doc) };
  };

  CR.searchPageState = function searchPageState(phrase) {
    var path = location.pathname.replace(/\/+$/, "");
    var params = new URLSearchParams(location.search);
    if (path === "/login" || path === "/i/flow/login" || path.indexOf("/i/flow/login/") === 0) return "login";
    if (path !== "/search" || !CR.queryMatchesPhrase(params.get("q") || "", phrase)) return "wrong-page";
    var body = (document.body && (document.body.innerText || document.body.textContent)) || "";
    var head = body.slice(0, 5000);
    if (/rate limit exceeded/i.test(head) || /Too many requests/i.test(head)) return "rate";
    var marked = document.documentElement && document.documentElement.getAttribute("data-cr-search");
    if (marked === "empty") return "empty";
    if (marked === "results") return "results";
    var column = document.querySelector(CR.SEL.primaryColumn) || document.querySelector("main") || document.body;
    var columnText = (column && (column.innerText || column.textContent)) || "";
    if (CR.searchLooksEmpty(head) || CR.searchLooksEmpty(columnText)) return "empty";
    if (CR.findTimelinePosts(document).length) return "results";
    return "loading";
  };
})();
