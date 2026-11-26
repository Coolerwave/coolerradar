(function () {
  "use strict";
  var CR = globalThis.CR;

  var STOP = new Set(
    ("a an the and or but if then else when at from by for of to in on with as is are was were " +
      "be been being it this that those these i you he she we they me him her us them my your his " +
      "their our not no nor so than too very can will just about into over after before up down " +
      "out off its im dont did does do have has had what which who whom how why where there here " +
      "all any some such only own same also would could should may might must shall because while " +
      "during without within across again further once each few more most between both under am " +
      "re ve ll d of our your youre theyre thats theres")
      .split(/\s+/)
  );

  var COMMON = new Set(
    ("people person time year day days way thing man woman life world work story today make made " +
      "know like get got going go see look want need think say said something anything really much " +
      "good great right left still even back first last there here new old many well never always " +
      "please thanks thank hello hey yes yeah okay ok just now one two three four five post tweet " +
      "thread video photo image link click follow share read watch listen feel think going gonna " +
      "wanna dont cant wont isnt arent wasnt werent didnt hasnt havent hadnt inside outside around " +
      "another every everyone someone anyone everyone today tomorrow yesterday morning night week " +
      "month question answer point part place home live love hate best worst better worse big small")
      .split(/\s+/)
  );

  function rarity(word) {
    if (!word || word.length <= 2 || STOP.has(word)) return 0;
    if (COMMON.has(word)) return 1;
    if (/^\d+$/.test(word)) return 0;
    var score = 2;
    if (word.length >= 8) score += 2;
    else if (word.length >= 5) score += 1;
    return score;
  }

  function scoreWindow(slice) {
    var rarities = slice.map(rarity);
    var stops = 0;
    var rare = 0;
    var total = 0;
    for (var i = 0; i < rarities.length; i++) {
      total += rarities[i];
      if (rarities[i] === 0) stops++;
      if (rarities[i] >= 2) rare++;
    }
    if (stops / slice.length > 0.5) return -1;
    if (rare < 2) return -1;
    return total + slice.length * 0.15;
  }

  /**
   * Pick 1–3 exact-phrase windows of 6–10 words.
   * The post is split into 1, 2, or 3 chunks so the phrases cover different
   * parts of the text instead of three overlapping cuts of the same sentence.
   * Stopword-heavy chunks are skipped.
   */
  CR.pickFragments = function pickFragments(cleaned) {
    var words = CR.words(cleaned);
    if (words.length < 6) return [];

    var chunks = 1;
    if (words.length < 15) chunks = 1;
    else if (words.length >= 24) chunks = 3;
    else chunks = 2;

    var picked = [];
    var chunkSize = Math.ceil(words.length / chunks);
    for (var c = 0; c < chunks; c++) {
      var from = c * chunkSize;
      var to = c === chunks - 1 ? words.length : Math.min(words.length, (c + 1) * chunkSize);
      var best = bestInRange(words, from, to);
      if (best) picked.push(best);
    }

    if (!picked.length) {
      var fallback = bestInRange(words, 0, words.length);
      if (fallback) picked.push(fallback);
    }

    picked.sort(function (a, b) {
      return a.start - b.start;
    });
    var seen = new Set();
    var unique = [];
    picked.forEach(function (item) {
      if (seen.has(item.text)) return;
      seen.add(item.text);
      unique.push(item);
    });
    return unique.slice(0, 3);
  };

  function bestInRange(words, from, to) {
    var best = null;
    var size;
    for (size = 6; size <= 10; size++) {
      var last = to - size;
      if (last < from) continue;
      for (var start = from; start <= last; start++) {
        var slice = words.slice(start, start + size);
        var score = scoreWindow(slice);
        if (score < 0) continue;
        if (
          !best ||
          score > best.score ||
          (score === best.score && size > best.end - best.start)
        ) {
          best = {
            start: start,
            end: start + size,
            score: score,
            text: slice.join(" ")
          };
        }
      }
    }
    // A short tail chunk may not hold a 6-word window that starts inside it.
    // Look slightly back into the previous chunk, then reject heavy overlap later.
    if (!best && to - from < 6 && from > 0) {
      return null;
    }
    return best;
  }

  CR._scoreWindow = scoreWindow;
  CR._rarity = rarity;
})();

/* ---- Retelling support: keyword queries and story features ---- */
(function () {
  "use strict";
  var CR = globalThis.CR;

  var CAP_SKIP = new Set(
    ("i im i'm ive i've id i'd ill i'll the a an and but or so if then when it its this that these those " +
      "he she we they you my your his her our their me him us them what why how who where which there here " +
      "just now today yesterday tomorrow monday tuesday wednesday thursday friday saturday sunday " +
      "january february march april may june july august september october november december " +
      "mr mrs ms dr breaking update thread lol omg yes no not")
      .split(/\s+/)
  );

  var GENERIC = new Set(
    ("girl girls boy boys guy guys man men woman women mom dad mother father wife husband son daughter " +
      "kid kids baby star stars ceo founder boss team company app phone money dollars dollar million billion " +
      "thousand award awards school university city town country government president police news video")
      .split(/\s+/)
  );

  function stem(word) {
    var w = word.replace(/'s$/, "").replace(/'/g, "");
    if (w.length > 5 && /ing$/.test(w)) return w.slice(0, -3);
    if (w.length > 4 && /ed$/.test(w)) return w.slice(0, -2);
    if (w.length > 4 && /es$/.test(w)) return w.slice(0, -2);
    if (w.length > 3 && /s$/.test(w) && !/ss$/.test(w)) return w.slice(0, -1);
    return w;
  }

  /**
   * Names, acronyms and numbers from the raw (not lowercased) text.
   * A capitalized word counts as a name when it does not start a sentence,
   * or when it is all caps (AVN), or when it is part of a run of capitalized words.
   */
  CR.storyEntities = function storyEntities(raw) {
    var text = String(raw == null ? "" : raw)
      .replace(/https?:\/\/\S+/gi, " ")
      .replace(/[@#][\p{L}\p{N}_]+/gu, " ");
    var out = new Set();
    var nums = text.match(/\b\d[\d,.]*\d\b|\b\d{2,}\b/g) || [];
    nums.forEach(function (n) {
      var clean = n.replace(/[,]/g, "");
      if (clean.replace(/\D/g, "").length >= 2) out.add(clean.replace(/\.$/, ""));
    });
    var tokens = text.split(/(\s+)/);
    var sentenceStart = true;
    var prevCap = false;
    for (var i = 0; i < tokens.length; i++) {
      var tok = tokens[i];
      if (!tok || /^\s+$/.test(tok)) {
        if (/\n/.test(tok)) sentenceStart = true;
        continue;
      }
      var word = tok.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}']+$/gu, "");
      var endsSentence = /[.!?:]["')\]]*$/.test(tok);
      if (word && /^\p{Lu}/u.test(word)) {
        var lower = word.toLowerCase().replace(/'s$/, "");
        var allCaps = word.length >= 2 && word === word.toUpperCase() && /\p{L}/u.test(word);
        if (!CAP_SKIP.has(lower) && lower.length >= 2 && (!sentenceStart || allCaps || prevCap)) {
          out.add(lower);
        }
        prevCap = !sentenceStart || allCaps;
      } else {
        prevCap = false;
      }
      sentenceStart = endsSentence;
      if (endsSentence) prevCap = false;
    }
    return out;
  };

  /** Stemmed content words (no stopwords, no very common words). */
  CR.storyWords = function storyWords(cleaned) {
    var out = new Set();
    CR.words(cleaned).forEach(function (w) {
      if (CR._rarity(w) < 1 || w.length < 3) return;
      out.add(stem(w));
    });
    return out;
  };

  /**
   * 1–2 keyword queries (no quotes) built from names, numbers and rare words.
   * A retelling keeps names and numbers even when every sentence is reworded,
   * so these find posts that an exact-phrase search misses.
   */
  CR.pickKeywordQueries = function pickKeywordQueries(cleaned, raw) {
    var entities = Array.from(CR.storyEntities(raw || cleaned)).filter(function (e) {
      return !/^\d{1,2}$/.test(e);
    });
    // Names in text order (the subject usually comes first); skip everyday words that were just capitalized.
    var names = entities
      .filter(function (e) {
        return !/^\d/.test(e) && CR._rarity(e) >= 2 && !GENERIC.has(e);
      });
    // Numbers: years and big or specific figures carry the story; round small ones (700, 1000) less so.
    var numbers = entities
      .filter(function (e) {
        return /^\d/.test(e);
      })
      .sort(function (a, b) {
        function weight(n) {
          var digits = n.replace(/\D/g, "");
          var w = digits.length;
          if (/^(19|20)\d\d$/.test(digits)) w += 3;
          if (/0{2,}$/.test(digits)) w -= 2;
          return w;
        }
        return weight(b) - weight(a);
      });
    var rare = CR.words(cleaned)
      .filter(function (w, i, all) {
        return CR._rarity(w) >= 3 && names.indexOf(w) === -1 && all.indexOf(w) === i;
      })
      .sort(function (a, b) {
        return b.length - a.length;
      });
    if (names.length + numbers.length < 2) return [];
    var anchor = names[0] || numbers[0];
    var otherNames = names.filter(function (n) {
      return n !== anchor;
    });
    var extras = rare
      .slice(0, 2)
      .concat(
        numbers
          .filter(function (n) {
            return n !== anchor;
          })
          .slice(0, 2)
      );

    // X search: space = AND, OR inside parentheses. One anchor name plus "any of" a few
    // other terms, so a retelling that drops or rewords one of them still shows up.
    function anyOf(list) {
      var terms = list.slice(0, 3);
      if (!terms.length) return "";
      if (terms.length === 1) return terms[0];
      return "(" + terms.join(" OR ") + ")";
    }
    var queries = [];
    if (otherNames.length) queries.push(anchor + " " + anyOf(otherNames));
    if (extras.length) queries.push(anchor + " " + anyOf(extras));
    return queries.map(function (q) {
      return { text: q, query: q, kind: "keywords" };
    });
  };

  /**
   * Search plan for one post: the best exact phrase plus keyword queries.
   * At most 3 searches per post, same as before.
   */
  CR.pickSearchQueries = function pickSearchQueries(cleaned, raw) {
    var exact = CR.pickFragments(cleaned).map(function (f) {
      return Object.assign({}, f, { query: '"' + f.text + '"', kind: "exact" });
    });
    var keywords = CR.pickKeywordQueries(cleaned, raw);
    if (!keywords.length) return exact;
    var best = exact.slice().sort(function (a, b) {
      return b.score - a.score;
    })[0];
    return (best ? [best] : []).concat(keywords).slice(0, 3);
  };

  /** Query string for a fragment, including fragments saved by older versions. */
  CR.fragmentQuery = function fragmentQuery(frag) {
    if (!frag) return "";
    if (frag.query) return frag.query;
    return '"' + String(frag.text || "").replace(/["“”]/g, "") + '"';
  };
})();
