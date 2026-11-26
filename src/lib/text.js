(function () {
  "use strict";
  var CR = globalThis.CR;

  /**
   * Normalize post text before matching.
   * Strips links, @mentions, hashtags, emoji, and extra whitespace, then lowercases.
   */
  CR.cleanText = function cleanText(raw) {
    var s = String(raw == null ? "" : raw);
    s = s.replace(/https?:\/\/\S+/gi, " ");
    s = s.replace(/\b(?:www\.)?[\w.-]+\.(?:com|net|org|co|io|gg|tv|me|app)\/\S+/gi, " ");
    s = s.replace(/@[\p{L}\p{N}_]+/gu, " ");
    s = s.replace(/#[\p{L}\p{N}_]+/gu, " ");
    s = s.replace(/\p{Extended_Pictographic}/gu, " ");
    s = s.replace(/\p{Regional_Indicator}/gu, " ");
    s = s.replace(/[\u200d\ufe0e\ufe0f]/g, " ");
    s = s.toLowerCase();
    s = s.replace(/[^\p{L}\p{N}\s']/gu, " ");
    s = s.replace(/\s+/g, " ").trim();
    return s;
  };

  CR.words = function words(cleaned) {
    if (!cleaned) return [];
    return String(cleaned).split(" ").filter(Boolean);
  };
})();
