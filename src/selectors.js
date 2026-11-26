/**
 * Every DOM selector CoolerRadar uses lives in this file.
 *
 * VERIFIED: named in the product brief as known-working on x.com.
 * REFERENCE: cross-checked against public selector notes (browser-cli x.com
 * reference and XActions, early 2026). This environment cannot open a
 * logged-in x.com session, so these were not re-checked live here.
 * BEST-GUESS: inferred. The code treats them as optional and falls back.
 */
(function () {
  "use strict";
  var CR = globalThis.CR;

  CR.SEL = {
    // FIRST CHOICE when the page still exposes test ids.
    // This user's build strips data-testid. Fallbacks live in timeline.js and scrape.js:
    // any <article> with a[href*="/status/"], div[lang] for text, visible "Pinned" /
    // "reposted" / "Replying to", and snowflake time from the status id. No <time> required.
    post: 'article[data-testid="tweet"]',
    postText: '[data-testid="tweetText"]',
    postFallback: "article",
    textLang: "div[lang]",

    // REFERENCE — tweet chrome. time is optional; many builds omit it.
    time: "time",
    statusLink: 'a[href*="/status/"]',
    socialContext: '[data-testid="socialContext"]',
    quote: '[data-testid="quoteTweet"]',
    userNameInPost: '[data-testid="User-Name"]',
    showMore: '[data-testid="tweet-text-show-more-link"]', // fallback: visible text "Show more"
    emptyState: '[data-testid="emptyState"], [data-testid="empty_state_header_text"]', // fallback: text "No results for"
    cell: '[data-testid="cellInnerDiv"]',

    // REFERENCE — profile. Edit profile also matches visible text and a[href="/settings/profile"].
    profileName: '[data-testid="UserName"]',
    editProfile: '[data-testid="editProfileButton"]',
    profileNavLink: '[data-testid="AppTabBar_Profile_Link"]',
    primaryColumn: '[data-testid="primaryColumn"]',
    tabs: '[role="tablist"]',

    // REFERENCE — account chrome. Any one of these can mean a session.
    // None of them, by itself, means logged out. See CR.decideSession.
    accountSwitcher: '[data-testid="SideNav_AccountSwitcher_Button"]',
    sidePostButton: '[data-testid="SideNav_NewTweet_Button"]',
    homeNav: '[data-testid="AppTabBar_Home_Link"]',

    // REFERENCE — composer. Fallback: [contenteditable="true"][role="textbox"], and a Post/Reply button.
    composer: '[data-testid="tweetTextarea_0"]',
    composerFallback: "[contenteditable='true'][role='textbox']",
    postButton: '[data-testid="tweetButton"]',
    postButtonInline: '[data-testid="tweetButtonInline"]',
    dialog: '[role="dialog"]',
    // BEST-GUESS — not in the 2026 public tables we checked. Optional anchor.
    toolBar: '[data-testid="toolBar"]',

    // REFERENCE — search
    searchInput: '[data-testid="SearchBox_Search_Input"]'
  };

  CR.profileHandleFromPath = function profileHandleFromPath(pathname) {
    var parts = String(pathname || "")
      .split("/")
      .filter(Boolean);
    if (parts.length !== 1) return null;
    var handle = parts[0];
    if (!/^[A-Za-z0-9_]{1,15}$/.test(handle)) return null;
    if (CR.RESERVED_PATHS[handle.toLowerCase()]) return null;
    return handle;
  };

  /** Path segments that are never profile handles. */
  CR.RESERVED_PATHS = {
    home: true,
    explore: true,
    search: true,
    notifications: true,
    messages: true,
    settings: true,
    i: true,
    compose: true,
    intent: true,
    login: true,
    signup: true,
    tos: true,
    privacy: true,
    jobs: true,
    account: true,
    share: true,
    hashtag: true,
    lists: true,
    bookmarks: true,
    communities: true,
    premium: true,
    verified: true,
    analytics: true,
    more: true,
    logout: true,
    welcome: true
  };
})();
