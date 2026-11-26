(function () {
  "use strict";
  var CR = globalThis.CR;

  CR.OTHER_PROFILE_NOTICE =
    "A text match does not prove copying. Phrases can be common, quotes can be legitimate, and authors sometimes repost their own work. Verify manually before drawing any conclusions.";

  CR.OWN_ONLY_NOTE =
    "CoolerRadar checks your own profile only. Open your profile while logged in to run a check.";

  CR.TEXT_ONLY_NOTE = "Text only for now. Videos, images and other creatives are not checked yet.";

  CR.OCR_URL = "https://help.x.com/en/using-x/original-content-rewards";

  /** What X lists for Original Content Rewards. CoolerRadar checks only the last line, and only text. */
  CR.OCR_CHECKLIST = [
    "X Premium subscription",
    "500 verified followers",
    "500K home timeline impressions from verified users in the last 90 days (replies don't count)",
    "Original content: copied or reuploaded posts are not eligible. CoolerRadar checks this one, for text."
  ];

  CR.DISCLAIMER =
    "Heuristic tool. A match is not proof of copying. Not affiliated with X Corp. Provided as is, without warranty.";

  CR.formatExact = function formatExact(ms) {
    var date = new Date(ms);
    if (Number.isNaN(date.getTime())) return "";
    return date.toISOString().replace(".000Z", "Z");
  };

  CR.formatLocal = function formatLocal(ms) {
    var date = new Date(ms);
    if (Number.isNaN(date.getTime())) return "";
    try {
      return new Intl.DateTimeFormat(undefined, {
        year: "numeric",
        month: "short",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
        timeZoneName: "short"
      }).format(date);
    } catch (err) {
      return CR.formatExact(ms);
    }
  };

  CR.exactPhraseUrl = function exactPhraseUrl(phrase, origin) {
    var cleaned = String(phrase || "").replace(/["“”]/g, "").replace(/\s+/g, " ").trim();
    var params = new URLSearchParams();
    params.set("q", '"' + cleaned + '"');
    params.set("src", "typed_query");
    params.set("f", "live");
    return String(origin || "https://x.com").replace(/\/$/, "") + "/search?" + params.toString();
  };

  /** Search URL for a prepared query: '"exact phrase"' or keywords with OR groups. */
  CR.searchUrl = function searchUrl(query, origin) {
    var q = String(query || "").replace(/[“”]/g, '"').replace(/\s+/g, " ").trim();
    var params = new URLSearchParams();
    params.set("q", q);
    params.set("src", "typed_query");
    params.set("f", "live");
    return String(origin || "https://x.com").replace(/\/$/, "") + "/search?" + params.toString();
  };

  CR.searchLooksEmpty = function searchLooksEmpty(text) {
    return /no results for/i.test(text || "") || /try searching for something else/i.test(text || "");
  };

  CR.queryMatchesPhrase = function queryMatchesPhrase(q, phrase) {
    function norm(value) {
      return String(value || "")
        .replace(/["“”]/g, "")
        .replace(/\s+/g, " ")
        .trim()
        .toLowerCase();
    }
    return norm(q) === norm(phrase) && norm(phrase).length > 0;
  };

  CR.safePostUrl = function safePostUrl(url) {
    if (!url) return null;
    try {
      var parsed = new URL(url, "https://x.com");
      var host = parsed.hostname.toLowerCase();
      var allowed =
        host === "x.com" ||
        host === "twitter.com" ||
        host === "mobile.x.com" ||
        host === "mobile.twitter.com";
      if (!allowed) return null;
      if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return null;
      return parsed.href;
    } catch (err) {
      return null;
    }
  };

  CR.replyComposerUrl = function replyComposerUrl(replyToId, link) {
    var params = new URLSearchParams();
    params.set("in_reply_to", String(replyToId));
    params.set("text", String(link || ""));
    return "https://x.com/intent/post?" + params.toString();
  };

  /**
   * Reply to the later post, prefilled with the earlier post's link.
   * The user sends it themselves.
   */
  CR.replyPlan = function replyPlan(source, match) {
    if (!source || !match || source.createdAt == null || match.createdAt == null) return null;
    var sourceUrl = CR.safePostUrl(source.url);
    var matchUrl = CR.safePostUrl(match.url);
    if (!sourceUrl || !matchUrl || !match.id || !source.id) return null;
    var sourceIsEarlier = source.createdAt <= match.createdAt;
    var earlierUrl = sourceIsEarlier ? sourceUrl : matchUrl;
    var laterId = sourceIsEarlier ? match.id : source.id;
    return {
      replyToId: String(laterId),
      text: earlierUrl,
      url: CR.replyComposerUrl(laterId, earlierUrl)
    };
  };

  CR.evidenceText = function evidenceText(source, match) {
    var lines = ["CoolerRadar evidence"];
    if (source && source.draft) {
      lines.push("Draft: " + (source.text || ""));
    } else {
      lines.push("Post: " + ((source && source.url) || ""));
      lines.push("Time: " + CR.formatExact(source && source.createdAt));
    }
    lines.push("Match: " + ((match && match.url) || ""));
    lines.push("Time: " + CR.formatExact(match && match.createdAt));
    lines.push("Similarity: " + CR.percent(match && match.similarity) + "%");
    return lines.join("\n");
  };

  CR.cardModel = function cardModel(audit) {
    var summary = (audit && audit.summary) || {};
    return {
      originality: summary.originality,
      copiedFromYou: summary.copiedFromYou || 0,
      checked: summary.checked || 0,
      planned: (audit && audit.planned) || summary.checked || 0,
      partial: !!(audit && audit.partial),
      checkedAt: audit && audit.checkedAt
    };
  };

  CR.allowsShareCard = function allowsShareCard(mode, audit) {
    if (mode !== "own") return false;
    if (audit && audit.partial) return false;
    return true;
  };

  CR.formatCardDate = function formatCardDate(ms) {
    var date = new Date(ms);
    if (Number.isNaN(date.getTime())) return "";
    try {
      return new Intl.DateTimeFormat("en-US", {
        month: "short",
        day: "numeric",
        year: "numeric"
      }).format(date);
    } catch (err) {
      return date.toISOString().slice(0, 10);
    }
  };

  CR.statusPresentation = function statusPresentation(report, mode) {
    if (mode !== "own") {
      var sims = (report.matches || []).map(function (m) {
        return m.similarity;
      });
      if (report.selfRepeat) sims.push(report.selfRepeat.similarity);
      if (!sims.length) return { tone: "clear", title: "No possible matches found" };
      var best = Math.max.apply(null, sims);
      return {
        tone: "possible",
        title: "Possible match found: " + CR.percent(best) + "% similar"
      };
    }
    if (report.classification === "unsearched") {
      return { tone: "muted", title: "Not searched", detail: report.note || "No distinctive phrase to search." };
    }
    if (report.classification === "earlier_match") {
      return {
        tone: "warn",
        title: "Earlier match",
        icon: "⚠️",
        detail:
          "Similar text was posted before yours, so X may not count this post as original. " +
          "Before you apply, delete it or rewrite it in your own words."
      };
    }
    if (report.classification === "copied_from_you") {
      return {
        tone: "alert",
        title: "Copied from you",
        icon: "🚨",
        detail: "Similar text was posted after yours. Yours came first: keep both links in case you need to appeal."
      };
    }
    if (report.classification === "story_earlier") {
      return {
        tone: "warn",
        title: "Same story posted earlier",
        icon: "📰",
        detail:
          "An earlier post tells the same story in different words (shared names, numbers and details). " +
          "It may be the same public news. If you retold that post, add your own angle and source, or remove it before you apply."
      };
    }
    if (report.classification === "story_later") {
      return {
        tone: "warn",
        title: "Same story posted later",
        icon: "📰",
        detail:
          "A later post tells the same story in different words (shared names, numbers and details). " +
          "It may be a retelling of yours, or the same public news. Compare them yourself."
      };
    }
    return { tone: "ok", title: "Original", icon: "✅", detail: "No similar posts found." };
  };

  CR.matchHeading = function matchHeading(mode, similarity, kind) {
    var pct = CR.percent(similarity);
    if (kind === "story") {
      return (mode === "own" ? "Same story, reworded · " : "Possible same story · ") + pct + "% overlap";
    }
    if (mode === "own") return pct + "% similar";
    return "Possible match found: " + pct + "% similar";
  };

  CR.selfRepeatLabel = function selfRepeatLabel(mode) {
    if (mode === "own") return "Similar to your earlier post";
    return "Possible match found";
  };

  CR.otherProfileHeadline = function otherProfileHeadline(summary) {
    var postsWith = summary.postsWithMatches || 0;
    return "Checked " + summary.checked + " posts. Possible matches on " + postsWith + ".";
  };

  CR.ownSummaryLine = function ownSummaryLine(summary) {
    var checked = summary && summary.checked;
    if (typeof checked === "number" && checked < 3) {
      return "Not enough posts checked (" + checked + (checked === 1 ? " post" : " posts") + ")";
    }
    var pct = summary.originality == null ? "—" : summary.originality + "%";
    var copies = summary.copiedFromYou || 0;
    var review = (summary.earlier || 0) + (summary.storyEarlier || 0);
    return (
      "Profile originality: " +
      pct +
      " · To review before applying: " +
      review +
      (review === 1 ? " post" : " posts") +
      (copies ? " · Copied from you: " + copies : "")
    );
  };

  CR.composerPresentation = function composerPresentation(report) {
    var external = (report && report.matches) || [];
    var selfRepeat = report && report.selfRepeat;
    if (!external.length && !selfRepeat) {
      return {
        tone: "ok",
        title: "No similar posts found",
        detail: "No posts with the same or reworded text turned up. Posting stays available."
      };
    }
    if (selfRepeat && !external.length) {
      return {
        tone: "warn",
        title: "Similar to your earlier post",
        detail: "This draft matches an older post from your profile check. Posting stays available."
      };
    }
    var allStory = external.every(function (m) {
      return m.kind === "story";
    });
    if (allStory) {
      return {
        tone: "warn",
        title: "Same story already posted",
        detail:
          "Another post tells this story with the same names and details. Your own angle or wording helps it count as original. Posting stays available."
      };
    }
    return {
      tone: "warn",
      title: "Similar text already exists",
      detail: "Review the time and the wording. Posting stays available."
    };
  };

  CR.countPostsWithMatches = function countPostsWithMatches(reports) {
    var n = 0;
    (reports || []).forEach(function (report) {
      if (!report || report.classification === "unsearched") return;
      if ((report.matches && report.matches.length) || report.selfRepeat) n++;
    });
    return n;
  };
})();
