(function () {
  "use strict";
  var CR = globalThis.CR;

  /** Word-bigram shingles. Texts shorter than 2 words become one shingle. */
  CR.wordShingles = function wordShingles(cleaned, k) {
    var n = k == null ? 2 : k;
    var words = CR.words(cleaned);
    var out = new Set();
    if (!words.length) return out;
    if (words.length < n) {
      out.add(words.join(" "));
      return out;
    }
    for (var i = 0; i <= words.length - n; i++) {
      out.add(words.slice(i, i + n).join(" "));
    }
    return out;
  };

  CR.jaccard = function jaccard(a, b) {
    if (!a.size || !b.size) return 0;
    var inter = 0;
    a.forEach(function (item) {
      if (b.has(item)) inter++;
    });
    var union = a.size + b.size - inter;
    if (!union) return 0;
    return inter / union;
  };

  /**
   * Similarity in 0..1. Identical cleaned strings are 1.
   * Otherwise Jaccard over word bigrams (k = 2).
   */
  CR.similarity = function similarity(left, right) {
    var a = left || "";
    var b = right || "";
    if (!a || !b) return 0;
    if (a === b) return 1;
    return CR.jaccard(CR.wordShingles(a, 2), CR.wordShingles(b, 2));
  };

  CR.MATCH_THRESHOLD = 0.7;

  CR.percent = function percent(similarity) {
    return Math.round(Number(similarity) * 100);
  };
})();

(function () {
  "use strict";
  var CR = globalThis.CR;

  function overlap(a, b) {
    if (!a.size || !b.size) return { shared: 0, ratio: 0 };
    var shared = 0;
    a.forEach(function (x) {
      if (b.has(x)) shared++;
    });
    // Set cosine: one post fully inside a much longer one does not score 100%.
    return { shared: shared, ratio: shared / Math.sqrt(a.size * b.size) };
  }

  CR.STORY_THRESHOLD = 0.5;
  CR.STORY_MIN_WORDS = 8;

  /**
   * "Same story" score for retellings: shared names/numbers and shared content words,
   * ignoring word order. Returns { score, match, sharedEntities }.
   * It never counts as a verbatim match: the UI shows it as a separate, neutral status.
   */
  CR.storySimilarity = function storySimilarity(left, right) {
    var a = left || {};
    var b = right || {};
    var aClean = a.cleaned != null ? a.cleaned : CR.cleanText(a.text || "");
    var bClean = b.cleaned != null ? b.cleaned : CR.cleanText(b.text || "");
    var wa = CR.storyWords(aClean);
    var wb = CR.storyWords(bClean);
    if (wa.size < CR.STORY_MIN_WORDS || wb.size < CR.STORY_MIN_WORDS) {
      return { score: 0, match: false, sharedEntities: 0 };
    }
    // A short post inside a much longer one is not "the same story".
    if (Math.min(wa.size, wb.size) / Math.max(wa.size, wb.size) < 0.35) {
      return { score: 0, match: false, sharedEntities: 0 };
    }
    var words = overlap(wa, wb);
    var ea = CR.storyEntities(a.text || aClean);
    var eb = CR.storyEntities(b.text || bClean);
    var ents = overlap(ea, eb);
    var score;
    if (ea.size >= 2 && eb.size >= 2) score = 0.55 * words.ratio + 0.45 * ents.ratio;
    else score = words.ratio * 0.9;
    // Same names alone are not the same story: require real word overlap too.
    var match =
      score >= CR.STORY_THRESHOLD &&
      words.ratio >= 0.35 &&
      (ents.shared >= 2 || words.ratio >= 0.6);
    return { score: score, match: match, sharedEntities: ents.shared, wordOverlap: words.ratio };
  };
})();

(function () {
  "use strict";
  var CR = globalThis.CR;

  /**
   * Near-verbatim check that survives truncation ("Show more" cuts one side short).
   * Jaccard over bigrams, or containment of the shorter text's bigrams in the longer one
   * when the shorter side is long enough to mean something.
   */
  CR.verbatimSimilarity = function verbatimSimilarity(left, right) {
    var a = left || "";
    var b = right || "";
    if (!a || !b) return 0;
    if (a === b) return 1;
    var sa = CR.wordShingles(a, 2);
    var sb = CR.wordShingles(b, 2);
    var jac = CR.jaccard(sa, sb);
    var small = Math.min(sa.size, sb.size);
    var large = Math.max(sa.size, sb.size);
    if (small < 15 || small / large < 0.3) return jac;
    // Truncation keeps the beginning, so the shorter text must start the way the longer one does.
    var shortText = sa.size <= sb.size ? a : b;
    var longText = shortText === a ? b : a;
    var head = CR.words(shortText).slice(0, 6).join(" ");
    if (CR.words(longText).slice(0, 6).join(" ") !== head) return jac;
    var inter = 0;
    var from = sa.size <= sb.size ? sa : sb;
    var to = from === sa ? sb : sa;
    from.forEach(function (x) {
      if (to.has(x)) inter++;
    });
    var contain = inter / small;
    // Containment counts as verbatim only when it is very high.
    return contain >= 0.85 ? Math.max(jac, contain) : jac;
  };

  /** True when the hit is mostly the post's own quoted post, not a match. */
  CR.isQuotedSource = function isQuotedSource(post, hitCleaned) {
    var quoted = post && post.quotedText ? CR.cleanText(post.quotedText) : "";
    if (!quoted || !hitCleaned) return false;
    return CR.verbatimSimilarity(quoted, hitCleaned) >= 0.7;
  };
})();
