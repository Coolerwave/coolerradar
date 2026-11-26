(function () {
  "use strict";
  var CR = globalThis.CR;

  CR.queryAllDeep = function queryAllDeep(root, selector) {
    var out = [];
    if (!root || !root.querySelectorAll) return out;
    var stack = [root];
    var seen = new Set();
    while (stack.length) {
      var node = stack.pop();
      if (!node || seen.has(node) || !node.querySelectorAll) continue;
      seen.add(node);
      node.querySelectorAll(selector).forEach(function (el) {
        out.push(el);
      });
      node.querySelectorAll("*").forEach(function (el) {
        if (el.shadowRoot) stack.push(el.shadowRoot);
      });
    }
    return out;
  };

  function statusIds(el) {
    var ids = new Set();
    if (!el || !el.querySelectorAll) return ids;
    var quote = el.querySelector('[data-testid="quoteTweet"]');
    el.querySelectorAll('a[href*="/status/"]').forEach(function (link) {
      if (quote && quote.contains(link)) return;
      var href = link.getAttribute("href") || "";
      var match = href.match(/\/status\/(\d+)/);
      if (match) ids.add(match[1]);
    });
    return ids;
  }

  function ownStatusCount(el) {
    var ids = new Set();
    if (!el || !el.querySelectorAll) return 0;
    el.querySelectorAll('a[href*="/status/"]').forEach(function (link) {
      var parent = link.parentElement;
      while (parent && parent !== el) {
        if (parent.tagName === "ARTICLE") return;
        parent = parent.parentElement;
      }
      var href = link.getAttribute("href") || "";
      var match = href.match(/\/status\/(\d+)/);
      if (match) ids.add(match[1]);
    });
    return ids.size;
  }

  function looksLikePost(el) {
    return ownStatusCount(el) >= 1;
  }

  function preferSmallest(list) {
    return list.filter(function (el) {
      return !list.some(function (other) {
        return other !== el && el.contains && el.contains(other);
      });
    });
  }

  function postsFromPinnedLabel(scope) {
    var roots = [];
    var nodes = CR.queryAllDeep(scope, "div, span");
    nodes.forEach(function (el) {
      var direct = "";
      for (var i = 0; i < el.childNodes.length; i++) {
        if (el.childNodes[i].nodeType === 3) direct += el.childNodes[i].textContent || "";
      }
      if (direct.replace(/\s+/g, " ").trim() !== "Pinned") return;
      var node = el;
      for (var depth = 0; depth < 12 && node; depth++) {
        if (node === scope.body || node === scope.documentElement) break;
        if (looksLikePost(node)) {
          roots.push(node);
          break;
        }
        node = node.parentElement;
      }
    });
    return roots;
  }

  function keepOuterPosts(list) {
    return list.filter(function (el) {
      if (!looksLikePost(el)) return false;
      var parent = el.parentElement;
      while (parent) {
        if (looksLikePost(parent)) return false;
        parent = parent.parentElement;
      }
      return true;
    });
  }

  /**
   * Document-wide. data-testid="tweet" first when it exists.
   * Otherwise any article that contains a status link. A time element is not required.
   * Nested quote articles are left inside the outer post.
   */
  CR.findTimelinePosts = function findTimelinePosts(doc) {
    var scope = doc || (typeof document !== "undefined" ? document : null);
    if (!scope) return [];
    var tweets = CR.queryAllDeep(scope, '[data-testid="tweet"]').filter(looksLikePost);
    if (tweets.length) return keepOuterPosts(tweets);

    var articles = keepOuterPosts(CR.queryAllDeep(scope, "article"));
    if (articles.length) return articles;

    var roles = keepOuterPosts(CR.queryAllDeep(scope, '[role="article"]'));
    if (roles.length) return roles;

    var cells = keepOuterPosts(CR.queryAllDeep(scope, '[data-testid="cellInnerDiv"]'));
    if (cells.length) return cells;

    return preferSmallest(postsFromPinnedLabel(scope));
  };

  CR.domDiagnostic = function domDiagnostic(doc) {
    var scope = doc || (typeof document !== "undefined" ? document : null);
    function count(selector) {
      return scope ? CR.queryAllDeep(scope, selector).length : 0;
    }
    var href = "";
    try {
      href = (scope && scope.location && scope.location.href) || "";
    } catch (err) {
      href = "";
    }
    if (!href && scope && scope.defaultView) {
      try {
        href = scope.defaultView.location.href;
      } catch (err) {
        href = "";
      }
    }
    return {
      href: href,
      articles: count("article"),
      tweetArticles: count('article[data-testid="tweet"]'),
      tweetAny: count('[data-testid="tweet"]'),
      tweetText: count('[data-testid="tweetText"]'),
      cells: count('[data-testid="cellInnerDiv"]'),
      statusLinks: count('a[href*="/status/"]'),
      times: count("time"),
      roleArticles: count('[role="article"]'),
      lang: count("div[lang]")
    };
  };

  CR.formatDomDiagnostic = function formatDomDiagnostic(diagnostic) {
    var d = diagnostic || {};
    return (
      " DOM " +
      (d.href || "") +
      " article=" +
      (d.articles || 0) +
      " tweet=" +
      (d.tweetArticles || 0) +
      " tweetAny=" +
      (d.tweetAny || 0) +
      " tweetText=" +
      (d.tweetText || 0) +
      " cell=" +
      (d.cells || 0) +
      " status=" +
      (d.statusLinks || 0) +
      " time=" +
      (d.times || 0) +
      " roleArticle=" +
      (d.roleArticles || 0) +
      " lang=" +
      (d.lang || 0)
    );
  };
})();