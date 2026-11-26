(function () {
  "use strict";
  var CR = globalThis.CR;

  CR.MIN_TEXT_CHARS = 60;
  CR.TARGET_POSTS = 25;

  var RESERVED_STATUS_HANDLES = { i: true, web: true, intent: true, share: true };

  /** Pull a post id and author handle out of a status URL, including /i/web/status/id. */
  CR.statusFromHref = function statusFromHref(href) {
    var text = String(href || "");
    if (text.indexOf("/status/") === -1) return null;
    var id = "";
    var handle = "";
    var re = /\/([A-Za-z0-9_]{1,15})\/status\/(\d+)/g;
    var match;
    while ((match = re.exec(text))) {
      id = match[2];
      if (!RESERVED_STATUS_HANDLES[match[1].toLowerCase()]) handle = match[1];
    }
    if (!id) {
      var bare = text.match(/\/status\/(\d+)/);
      if (!bare) return null;
      id = bare[1];
    }
    return { id: id, handle: handle };
  };

  /** "Ada reposted" is a repost. "Pinned" and the Repost button label are not. */
  CR.socialContextIsRepost = function socialContextIsRepost(text) {
    return /\breposted\b/i.test(String(text || ""));
  };

  /** A reply banner reads "Replying to …". Action labels like "Reply" do not. */
  CR.textLooksLikeReplyContext = function textLooksLikeReplyContext(text) {
    return /^\s*replying to\b/i.test(String(text || ""));
  };

  CR.auditSkipReason = function auditSkipReason(post, profileHandle) {
    if (!post) return "unparsed";
    if (post.isRepost) return "repost";
    if (post.isReply) return "reply";
    if (!post.id) return "no-id";
    if (post.createdAt == null) return "no-time";
    if ((post.cleaned || "").length < CR.MIN_TEXT_CHARS) return "too-short";
    if (
      profileHandle &&
      post.handle &&
      !post.authorAssumed &&
      String(post.handle).toLowerCase() !== String(profileHandle).toLowerCase()
    ) {
      return "other-author";
    }
    return "";
  };

  CR.shouldAuditPost = function shouldAuditPost(post, profileHandle) {
    return CR.auditSkipReason(post, profileHandle) === "";
  };

  /** Higher scores are the post's own permalink, not a photo or analytics link. */
  CR.statusLinkScore = function statusLinkScore(href) {
    var path = String(href || "");
    try {
      path = new URL(path, "https://x.com").pathname;
    } catch (err) {
      path = String(href || "");
    }
    if (!/\/status\/\d+/.test(path)) return -1;
    if (/\/status\/\d+\/(photo|video|analytics|likes|retweets|quotes)(\/|$)/.test(path)) return 1;
    if (/\/i\/web\/status\/\d+\/?$/.test(path)) return 3;
    if (/\/[A-Za-z0-9_]{1,15}\/status\/\d+\/?$/.test(path)) return 5;
    if (/\/status\/\d+\/?$/.test(path)) return 4;
    return 2;
  };

  CR.smallProfileNote = function smallProfileNote(count) {
    var n = count || 0;
    if (!n || n >= CR.TARGET_POSTS) return "";
    return "Only " + n + (n === 1 ? " post" : " posts") + " long enough to check.";
  };

  CR.collectionBreakdown = function collectionBreakdown(stats) {
    var tally = stats || {};
    var seen = tally.seen || 0;
    if (!seen) return "";
    var parts = [seen + " found: " + (tally.kept || 0) + " checked"];
    function add(count, singular, plural) {
      if (!count) return;
      parts.push(count + " " + (count === 1 ? singular : plural));
    }
    add(tally.reply, "reply", "replies");
    add(tally.repost, "repost", "reposts");
    add(tally["too-short"], "short", "short");
    add(tally["other-author"], "other author", "other authors");
    return parts.join(", ");
  };

  CR.partialHeadline = function partialHeadline(checked, planned) {
    return "Partial: " + (checked || 0) + " of " + (planned || checked || 0) + " checked";
  };

  CR.describeCollection = function describeCollection(stats) {
    var tally = stats || {};
    var seen = tally.seen || 0;
    if (!seen) {
      return "No posts were found in the timeline yet. The page may still be loading. Scroll the profile and try again.";
    }
    var parts = [];
    function add(count, singular, plural) {
      if (!count) return;
      parts.push(count + " " + (count === 1 ? singular : plural || singular));
    }
    add(tally.reply, "reply", "replies");
    add(tally.repost, "repost", "reposts");
    add(tally["too-short"], "too short");
    add(tally["other-author"], "other author", "other authors");
    add(tally["no-time"], "missing a time");
    add(tally["no-id"], "missing an id");
    add(tally.unparsed, "unparsed");
    if (!parts.length) parts.push("none matched the filters");
    return "Found " + seen + " posts: " + parts.join(", ") + ".";
  };

  /**
   * Classify one post against search hits and the author's other posts.
   * Hits below 70% are ignored. Same-id hits are ignored.
   * Same-handle (or known own-post id) matches become a self-repeat flag
   * when they are older. They are not treated as someone else's match.
   * An earlier external match outranks a later one: monetization risk first.
   * Equal timestamps count as earlier, because we cannot show the user was first.
   */
  CR.classifyPost = function classifyPost(post, hits, ownPosts) {
    var ownIds = new Set();
    (ownPosts || []).forEach(function (item) {
      if (item && item.id) ownIds.add(String(item.id));
    });
    var ownHandle = String(post.handle || "").toLowerCase();
    var pool = [];
    (hits || []).forEach(function (hit) {
      pool.push(hit);
    });
    (ownPosts || []).forEach(function (item) {
      pool.push(item);
    });

    var seen = new Set([String(post.id)]);
    var matches = [];
    var selfRepeat = null;

    pool.forEach(function (raw) {
      if (!raw || raw.id == null) return;
      var id = String(raw.id);
      if (seen.has(id)) return;
      var cleaned = raw.cleaned != null ? raw.cleaned : CR.cleanText(raw.text || "");
      if (CR.isQuotedSource && CR.isQuotedSource(post, cleaned)) return;
      var score = CR.verbatimSimilarity
        ? CR.verbatimSimilarity(post.cleaned || "", cleaned)
        : CR.similarity(post.cleaned || "", cleaned);
      var kind = "verbatim";
      var shared = 0;
      if (score < CR.MATCH_THRESHOLD) {
        // Not a near-verbatim copy. Check for a retelling: same names, numbers and content words.
        var story = CR.storySimilarity
          ? CR.storySimilarity({ text: post.text, cleaned: post.cleaned }, { text: raw.text, cleaned: cleaned })
          : null;
        if (!story || !story.match) return;
        score = story.score;
        kind = "story";
        shared = story.sharedEntities;
      }
      if (raw.createdAt == null) return;
      seen.add(id);

      var handle = raw.handle || "";
      var isSelf =
        (ownHandle && String(handle).toLowerCase() === ownHandle) || ownIds.has(id);
      var item = {
        id: id,
        handle: handle,
        url: raw.url || null,
        text: raw.text || cleaned,
        createdAt: raw.createdAt,
        similarity: score,
        kind: kind,
        sharedEntities: shared
      };

      if (isSelf) {
        // Retelling your own older story is normal; only near-verbatim self-repeats are flagged.
        if (kind === "verbatim" && raw.createdAt < post.createdAt) {
          if (!selfRepeat || score > selfRepeat.similarity) selfRepeat = item;
        }
        return;
      }

      item.direction = raw.createdAt <= post.createdAt ? "earlier" : "later";
      matches.push(item);
    });

    matches.sort(function (a, b) {
      var ka = a.kind === "verbatim" ? 0 : 1;
      var kb = b.kind === "verbatim" ? 0 : 1;
      return ka - kb || b.similarity - a.similarity || a.createdAt - b.createdAt;
    });

    var earlier = matches.filter(function (m) {
      return m.direction === "earlier";
    });
    var later = matches.filter(function (m) {
      return m.direction === "later";
    });

    function verbatim(list) {
      return list.filter(function (m) {
        return m.kind !== "story";
      });
    }
    var classification = "original";
    if (verbatim(earlier).length) classification = "earlier_match";
    else if (verbatim(later).length) classification = "copied_from_you";
    else if (earlier.length) classification = "story_earlier";
    else if (later.length) classification = "story_later";

    return {
      classification: classification,
      matches: matches,
      earlier: earlier,
      later: later,
      selfRepeat: selfRepeat
    };
  };

  CR.summarizeAudit = function summarizeAudit(reports) {
    var counted = [];
    (reports || []).forEach(function (report) {
      if (report && report.classification !== "unsearched") counted.push(report);
    });
    var copiedFromYou = 0;
    var earlier = 0;
    var selfRepeats = 0;
    var originalWork = 0;
    var storyEarlier = 0;
    var storyLater = 0;
    var matchIds = [];
    counted.forEach(function (report) {
      if (report.classification === "copied_from_you") copiedFromYou++;
      if (report.classification === "earlier_match") earlier++;
      if (report.classification === "story_earlier") storyEarlier++;
      if (report.classification === "story_later") storyLater++;
      if (report.selfRepeat) selfRepeats++;
      if (
        report.classification !== "earlier_match" &&
        report.classification !== "story_earlier" &&
        !report.selfRepeat
      ) {
        originalWork++;
      }
      (report.matches || []).forEach(function (match) {
        matchIds.push(String(match.id));
      });
    });
    var checked = counted.length;
    var originality = checked === 0 ? null : Math.round((originalWork / checked) * 100);
    var postsWithMatches = 0;
    counted.forEach(function (report) {
      if ((report.matches && report.matches.length) || report.selfRepeat) postsWithMatches++;
    });
    var unique = [];
    var seen = new Set();
    matchIds.forEach(function (id) {
      if (!seen.has(id)) {
        seen.add(id);
        unique.push(id);
      }
    });
    return {
      checked: checked,
      unsearched: (reports || []).length - checked,
      copiedFromYou: copiedFromYou,
      earlier: earlier,
      storyEarlier: storyEarlier,
      storyLater: storyLater,
      sameStory: storyEarlier + storyLater,
      selfRepeats: selfRepeats,
      originalWork: originalWork,
      originality: originality,
      postsWithMatches: postsWithMatches,
      matchIds: unique
    };
  };

  CR.newMatchIds = function newMatchIds(previousIds, nextIds) {
    var prev = new Set((previousIds || []).map(String));
    var out = [];
    var seen = new Set();
    (nextIds || []).forEach(function (id) {
      var key = String(id);
      if (prev.has(key) || seen.has(key)) return;
      seen.add(key);
      out.push(key);
    });
    return out;
  };

  CR.newMatchLine = function newMatchLine(count) {
    if (!count) return "";
    if (count === 1) return "+1 new match since last check";
    return "+" + count + " new matches since last check";
  };

  CR.randomDelayMs = function randomDelayMs(rng) {
    var roll = typeof rng === "function" ? rng() : Math.random();
    if (roll < 0) roll = 0;
    if (roll > 1) roll = 1;
    return Math.round(3000 + roll * 3000);
  };
})();
