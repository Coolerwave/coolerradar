(function () {
  "use strict";
  var CR = globalThis.CR;

  function append(node, kid) {
    if (kid == null || kid === false) return;
    if (Array.isArray(kid)) {
      kid.forEach(function (item) {
        append(node, item);
      });
      return;
    }
    node.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
  }

  CR.h = function h(tag, props) {
    var node = document.createElement(tag);
    var kids = Array.prototype.slice.call(arguments, 2);
    if (props) {
      Object.keys(props).forEach(function (key) {
        var value = props[key];
        if (value == null || value === false) return;
        if (key === "class") node.className = value;
        else if (key === "text") node.textContent = value;
        else if (typeof value === "function" && key.indexOf("on") === 0) {
          node.addEventListener(key.slice(2).toLowerCase(), value);
        } else node.setAttribute(key, value === true ? "" : String(value));
      });
    }
    kids.forEach(function (kid) {
      append(node, kid);
    });
    return node;
  };

  CR.syncTheme = function syncTheme(node) {
    if (!node) return;
    var bg = "rgb(255, 255, 255)";
    try {
      bg = getComputedStyle(document.body).backgroundColor || bg;
    } catch (err) {
      bg = "rgb(255, 255, 255)";
    }
    var parts = String(bg).match(/[\d.]+/g) || [];
    var r = Number(parts[0] || 255);
    var g = Number(parts[1] || 255);
    var b = Number(parts[2] || 255);
    var luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    node.dataset.theme = luminance < 140 ? "dark" : "light";
  };

  function diagnostics(rerender) {
    return CR.h(
      "div",
      { class: "cr-diag" },
      CR.h("button", {
        type: "button",
        class: "cr-ghost",
        text: CR.diagnosticsOpen ? "Hide diagnostics" : "Diagnostics",
        onClick: function () {
          CR.diagnosticsOpen = !CR.diagnosticsOpen;
          if (typeof rerender === "function") rerender();
        }
      }),
      CR.diagnosticsOpen
        ? CR.h("pre", {
            class: "cr-diag-log",
            text:
              [CR.collectLog || ""]
                .concat(CR.scrollRounds || [])
                .concat(CR.trace || [])
                .filter(Boolean)
                .join("\n") || "No log lines yet."
          })
        : null
    );
  }

  function logo() {
    return CR.h(
      "span",
      { class: "cr-logo" },
      CR.h("span", { class: "cr-radar", "aria-hidden": "true" }),
      CR.h("span", { text: "CoolerRadar" })
    );
  }

  CR.ensureSlot = function ensureSlot(handle) {
    var slot = document.getElementById("coolerradar-slot");
    if (slot && slot.isConnected && slot.dataset.handle === handle) {
      CR.syncTheme(slot);
      return slot;
    }
    if (slot && slot.parentNode) slot.parentNode.removeChild(slot);
    slot = CR.h("div", { id: "coolerradar-slot" });
    slot.dataset.handle = handle || "";
    var tabs = document.querySelector(CR.SEL.tabs);
    var name = document.querySelector(CR.SEL.profileName);
    var column = document.querySelector(CR.SEL.primaryColumn);
    if (tabs && tabs.parentElement) tabs.parentElement.insertBefore(slot, tabs);
    else if (name && name.parentElement) name.insertAdjacentElement("afterend", slot);
    else if (column) column.insertBefore(slot, column.firstChild);
    else {
      slot.classList.add("cr-floating");
      document.body.appendChild(slot);
    }
    CR.syncTheme(slot);
    return slot;
  };

  CR.ensureBanner = function ensureBanner() {
    var banner = document.getElementById("coolerradar-banner");
    if (banner && banner.isConnected) {
      CR.syncTheme(banner);
      return banner;
    }
    banner = CR.h("div", { id: "coolerradar-banner" });
    document.documentElement.appendChild(banner);
    CR.syncTheme(banner);
    return banner;
  };

  function progressBlock(checked, total, detail) {
    var ratio = total > 0 ? Math.max(0, Math.min(1, checked / total)) : 0;
    var label = total > 0 ? "Checked " + checked + " of " + total : "Loading posts…";
    return CR.h(
      "div",
      { class: "cr-progress" },
      CR.h("p", { class: "cr-progress-label", role: "status", "aria-live": "polite", text: label }),
      CR.h("div", { class: "cr-bar" }, CR.h("span", { style: "width:" + Math.round(ratio * 100) + "%" })),
      detail ? CR.h("p", { class: "cr-detail", text: detail }) : null
    );
  }

  function fallbackCopy(text) {
    var area = CR.h("textarea", { class: "cr-offscreen" });
    area.value = text;
    document.body.appendChild(area);
    area.select();
    try {
      document.execCommand("copy");
    } catch (err) {
      // Leave the button label unchanged when both copy paths fail.
    }
    area.remove();
  }

  function copyButton(source, match) {
    var button = CR.h("button", { type: "button", class: "cr-text-btn", text: "Copy evidence" });
    button.addEventListener("click", function () {
      var text = CR.evidenceText(source, match);
      var done = function () {
        button.textContent = "On clipboard";
        setTimeout(function () {
          button.textContent = "Copy evidence";
        }, 1400);
      };
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(done).catch(function () {
          fallbackCopy(text);
          done();
        });
      } else {
        fallbackCopy(text);
        done();
      }
    });
    return button;
  }

  function replyLink(source, match, mode) {
    var plan = CR.replyPlan(source, match);
    if (!plan) return null;
    return CR.h("a", {
      class: "cr-text-btn",
      href: plan.url,
      target: "_blank",
      rel: "noopener noreferrer",
      text: mode === "own" ? "Reply with original link" : "Reply with earlier link"
    });
  }

  function postFace(role, post) {
    var href = CR.safePostUrl(post && post.url);
    return CR.h(
      "article",
      { class: "cr-post" },
      CR.h("p", { class: "cr-role", text: role }),
      post && post.handle ? CR.h("p", { class: "cr-account", text: "@" + post.handle }) : null,
      CR.h("time", {
        datetime: CR.formatExact(post && post.createdAt),
        text: CR.formatLocal(post && post.createdAt)
      }),
      CR.h("p", { class: "cr-iso", text: CR.formatExact(post && post.createdAt) }),
      href
        ? CR.h("a", {
            href: href,
            target: "_blank",
            rel: "noopener noreferrer",
            text: "Open post"
          })
        : null,
      CR.h("p", { class: "cr-body", text: (post && post.text) || "" })
    );
  }

  function matchBlock(source, match, mode) {
    var heading = CR.matchHeading(mode, match.similarity, match.kind);
    var rightRole = mode === "own" ? (match.direction === "earlier" ? "Earlier post" : "Later post") : "Possible match";
    return CR.h(
      "div",
      { class: "cr-match" },
      CR.h("p", { class: "cr-match-title", text: heading }),
      CR.h(
        "div",
        { class: "cr-pair" },
        postFace(mode === "own" ? "Your post" : "Audited post", source),
        postFace(rightRole, match)
      ),
      CR.h(
        "div",
        { class: "cr-actions" },
        copyButton(source, match),
        // A retelling can be the same public news, so no "reply with original link" for it.
        match.kind === "story" ? null : replyLink(source, match, mode)
      )
    );
  }

  function selfBlock(source, repeat, mode) {
    if (!repeat) return null;
    var label = CR.selfRepeatLabel(mode);
    var heading =
      mode === "own"
        ? label + " · " + CR.percent(repeat.similarity) + "%"
        : "Possible match found: " + CR.percent(repeat.similarity) + "% similar";
    return CR.h(
      "div",
      { class: "cr-match cr-self" },
      CR.h("p", { class: "cr-match-title", text: heading }),
      CR.h(
        "div",
        { class: "cr-pair" },
        postFace(mode === "own" ? "This post" : "Audited post", source),
        postFace(mode === "own" ? "Your earlier post" : "Possible match", repeat)
      ),
      CR.h("div", { class: "cr-actions" }, copyButton(source, repeat), replyLink(source, repeat, mode))
    );
  }

  function reportCard(report, mode) {
    var status = CR.statusPresentation(report, mode);
    var icon = mode === "own" && status.icon ? status.icon + " " : "";
    var children = [
      CR.h("h3", { class: "cr-status cr-" + status.tone, text: icon + status.title }),
      status.detail ? CR.h("p", { class: "cr-detail", text: status.detail }) : null
    ];
    if (mode !== "own") {
      (report.matches || []).forEach(function (match) {
        children.push(matchBlock(report, match, mode));
      });
      if (report.selfRepeat) children.push(selfBlock(report, report.selfRepeat, mode));
    } else {
      (report.matches || []).forEach(function (match) {
        children.push(matchBlock(report, match, mode));
      });
      if (report.selfRepeat) children.push(selfBlock(report, report.selfRepeat, mode));
    }
    return CR.h("section", { class: "cr-report" }, children);
  }

  function resultsView(audit, mode) {
    var summary = audit.summary || {};
    var posts = audit.posts || [];
    var notable = [];
    var quiet = [];
    posts.forEach(function (report) {
      var has =
        (report.matches && report.matches.length) ||
        report.selfRepeat ||
        report.classification === "earlier_match" ||
        report.classification === "unsearched";
      if (has) notable.push(report);
      else quiet.push(report);
    });
    var headline = mode === "own" ? CR.ownSummaryLine(summary) : CR.otherProfileHeadline(summary);
    if (audit.partial && !(mode === "own" && (summary.checked || 0) < 3)) {
      headline = CR.partialHeadline(summary.checked, audit.planned || summary.checked);
    }
    var whyStopped = audit.partial ? audit.stopReason || "Stopped early. This is a partial check." : "";
    var head;
    if (mode === "own") {
      head = [
        CR.h("p", { class: "cr-summary", text: headline }),
        audit.newMatchIds && audit.newMatchIds.length && !audit.firstCheck
          ? CR.h("p", { class: "cr-new", text: CR.newMatchLine(audit.newMatchIds.length) })
          : null,
        audit.breakdown ? CR.h("p", { class: "cr-detail", text: audit.breakdown }) : null,
        !audit.breakdown && audit.smallNote ? CR.h("p", { class: "cr-detail", text: audit.smallNote }) : null,
        whyStopped ? CR.h("p", { class: "cr-detail", text: whyStopped }) : null,
        audit.warnings
          ? CR.h("p", {
              class: "cr-detail",
              text:
                audit.warnings +
                (audit.warnings === 1 ? " search" : " searches") +
                " didn't finish. Some matches may be missing."
            })
          : null,
        CR.allowsShareCard(mode, audit)
          ? CR.h("button", {
              type: "button",
              class: "cr-primary",
              text: "Export PNG",
              onClick: function () {
                CR.downloadCard(CR.cardModel(audit));
              }
            })
          : null
      ];
    } else {
      head = [
        CR.h("p", { class: "cr-summary", text: headline }),
        CR.h("p", { class: "cr-notice", text: CR.OTHER_PROFILE_NOTICE }),
        audit.breakdown ? CR.h("p", { class: "cr-detail", text: audit.breakdown }) : null,
        !audit.breakdown && audit.smallNote ? CR.h("p", { class: "cr-detail", text: audit.smallNote }) : null,
        whyStopped ? CR.h("p", { class: "cr-detail", text: whyStopped }) : null
      ];
    }
    return CR.h(
      "div",
      { class: "cr-stack" },
      head,
      notable.map(function (report) {
        return reportCard(report, mode);
      }),
      quiet.length
        ? CR.h(
            "details",
            { class: "cr-quiet" },
            CR.h("summary", {
              text: quiet.length + (quiet.length === 1 ? " post with no similar match" : " posts with no similar match")
            }),
            quiet.map(function (report) {
              return reportCard(report, mode);
            })
          )
        : null,
      requirementsBlock(false),
      CR.h("p", {
        class: "cr-fine",
        text:
          "Exact copies are shown from 70% similar; reworded retellings show as Same story. " +
          CR.TEXT_ONLY_NOTE +
          " " +
          CR.DISCLAIMER
      })
    );
  }

  /** X's own requirements, so a newcomer sees what else can cause a rejection. */
  function requirementsBlock(open) {
    return CR.h(
      "details",
      Object.assign({ class: "cr-quiet cr-reqs" }, open ? { open: "" } : {}),
      CR.h("summary", { text: "Why X can reject an application" }),
      CR.h("p", { class: "cr-detail", text: "X lists these requirements for Original Content Rewards:" }),
      CR.h(
        "ul",
        { class: "cr-detail" },
        CR.OCR_CHECKLIST.map(function (line) {
          return CR.h("li", { text: line });
        })
      ),
      CR.h("p", {
        class: "cr-detail",
        text: "CoolerRadar can't see your followers or impressions, and a clean result doesn't guarantee approval."
      }),
      CR.h("a", {
        href: CR.OCR_URL,
        target: "_blank",
        rel: "noopener noreferrer",
        text: "X's rules for Original Content Rewards"
      })
    );
  }

  CR.renderPanel = function renderPanel(view) {
    CR.lastView = view;
    var slot = CR.ensureSlot(view.handle || "");
    slot.dataset.hold = view.type === "idle" ? "" : "1";
    slot.replaceChildren();
    var body;
    if (view.type === "idle") {
      var cached = view.cached;
      body = CR.h(
        "div",
        { class: "cr-stack" },
        CR.h("p", {
          class: "cr-lead",
          text:
            "Applying for X monetization? Check your recent posts first. CoolerRadar finds posts with the same or " +
            "reworded text already on x.com, so you can rewrite or remove them before you apply."
        }),
        CR.h("p", { class: "cr-detail", text: CR.TEXT_ONLY_NOTE }),
        cached
          ? CR.h("p", {
              class: "cr-detail",
              text: cached.partial
                ? CR.partialHeadline((cached.summary || {}).checked, cached.planned || (cached.summary || {}).checked)
                : view.own
                  ? CR.ownSummaryLine(cached.summary || {})
                  : CR.otherProfileHeadline(cached.summary || {})
            })
          : null,
        cached && cached.newMatchIds && cached.newMatchIds.length
          ? CR.h("p", { class: "cr-new", text: CR.newMatchLine(cached.newMatchIds.length) })
          : null,
        CR.h(
          "div",
          { class: "cr-row" },
          CR.h("button", {
            type: "button",
            class: "cr-primary",
            text: "Quick check",
            onClick: function () {
              if (view.onCheck) view.onCheck(10);
            }
          }),
          CR.h("button", {
            type: "button",
            class: "cr-ghost",
            text: "Full check",
            onClick: function () {
              if (view.onCheck) view.onCheck(25);
            }
          }),
          cached
            ? CR.h("button", {
                type: "button",
                class: "cr-ghost",
                text: "View last results",
                onClick: view.onViewCached
              })
            : null
        ),
        requirementsBlock(false)
      );
    } else if (view.type === "notice") {
      body = CR.h(
        "div",
        { class: "cr-stack" },
        CR.h("p", { class: "cr-notice", text: CR.OTHER_PROFILE_NOTICE }),
        CR.h(
          "div",
          { class: "cr-row" },
          CR.h("button", {
            type: "button",
            class: "cr-primary",
            text: "I understand",
            onClick: view.onAccept
          }),
          CR.h("button", { type: "button", class: "cr-ghost", text: "Cancel", onClick: view.onCancel })
        )
      );
    } else if (view.type === "progress") {
      body = CR.h(
        "div",
        { class: "cr-stack" },
        progressBlock(view.checked || 0, view.total || 0, view.detail || ""),
        CR.h("button", { type: "button", class: "cr-ghost", text: "Cancel", onClick: view.onCancel })
      );
    } else if (view.type === "results") {
      body = resultsView(view.audit, view.own ? "own" : "other");
    } else if (view.type === "note") {
      body = CR.h("p", { class: "cr-lead", text: view.message || "" });
    } else if (view.type === "error") {
      body = CR.h(
        "div",
        { class: "cr-stack" },
        CR.h("p", { class: "cr-status cr-warn", text: view.message || "The check stopped." }),
        CR.h("button", { type: "button", class: "cr-primary", text: "Back", onClick: view.onBack })
      );
    } else if (view.type === "paused") {
      body = CR.h(
        "div",
        { class: "cr-stack" },
        CR.h("p", { class: "cr-status cr-warn", text: view.message || "Paused." }),
        CR.h(
          "div",
          { class: "cr-row" },
          CR.h("button", { type: "button", class: "cr-primary", text: "Resume", onClick: view.onResume }),
          CR.h("button", { type: "button", class: "cr-ghost", text: "Cancel", onClick: view.onCancel })
        )
      );
    } else {
      body = CR.h("p", { text: "" });
    }

    slot.append(
      CR.h(
        "section",
        { class: "cr-panel", "aria-label": "CoolerRadar" },
        CR.h(
          "header",
          { class: "cr-head" },
          logo(),
          CR.h(
            "span",
            { class: "cr-head-side" },
            view.handle ? CR.h("span", { class: "cr-at", text: "@" + view.handle }) : null,
            view.type !== "idle"
              ? CR.h("button", {
                  type: "button",
                  class: "cr-close",
                  title: "Close",
                  "aria-label": "Close",
                  text: "×",
                  onClick: function () {
                    if (view.onClose) view.onClose();
                    else if (CR.dismissPanel) CR.dismissPanel();
                  }
                })
              : null
          )
        ),
        body,
        diagnostics(function () {
          CR.renderPanel(view);
        })
      )
    );
    return slot;
  };

  CR.applyProgress = function applyProgress(state) {
    if (!state) return;
    CR.progressState = state;
    var onProfile = !!(
      state.handle &&
      CR.profileHandleFromLocation &&
      CR.profileHandleFromLocation() === state.handle
    );
    if (onProfile) CR.renderPanel(state);
    if (!onProfile || state.type === "progress") CR.renderBanner(state);
  };

  CR.renderBanner = function renderBanner(view) {
    var banner = CR.ensureBanner();
    banner.replaceChildren();
    var total = view.total || 0;
    var checked = view.checked || 0;
    var ratio = total > 0 ? Math.max(0, Math.min(1, checked / total)) : 0;
    banner.append(
      logo(),
      CR.h("p", {
        class: "cr-banner-text",
        role: "status",
        text: total ? "Checked " + checked + " of " + total : view.detail || "CoolerRadar"
      }),
      total
        ? CR.h("div", { class: "cr-bar" }, CR.h("span", { style: "width:" + Math.round(ratio * 100) + "%" }))
        : null,
      view.detail && total ? CR.h("p", { class: "cr-banner-detail", text: view.detail }) : null,
      view.onCancel
        ? CR.h("button", { type: "button", class: "cr-ghost cr-banner-cancel", text: "Cancel", onClick: view.onCancel })
        : null
    );
  };

  CR.clearBanner = function clearBanner() {
    var banner = document.getElementById("coolerradar-banner");
    if (banner) banner.remove();
  };

  CR.renderComposer = function renderComposer(view) {
    var pop = document.getElementById("coolerradar-popover");
    if (!pop) {
      pop = CR.h("div", { id: "coolerradar-popover" });
      document.body.appendChild(pop);
    }
    CR.syncTheme(pop);
    pop.replaceChildren();
    var inner;
    if (view.type === "short") {
      inner = CR.h("p", {
        class: "cr-detail",
        text: "Write a bit more. Checks start around 60 characters after links, mentions, hashtags, and emoji are removed."
      });
    } else if (view.type === "progress") {
      inner = progressBlock(view.checked || 0, view.total || 0, view.detail || "");
    } else if (view.type === "results") {
      var status = CR.composerPresentation(view.report);
      inner = CR.h(
        "div",
        { class: "cr-stack" },
        CR.h("h3", { class: "cr-status cr-" + status.tone, text: status.title }),
        CR.h("p", { class: "cr-detail", text: status.detail }),
        view.note ? CR.h("p", { class: "cr-detail", text: view.note }) : null,
        (view.report.matches || []).map(function (match) {
          return CR.h(
            "div",
            { class: "cr-match" },
            CR.h("p", { class: "cr-match-title", text: CR.matchHeading("own", match.similarity, match.kind) }),
            postFace(match.direction === "later" ? "Later post" : "Earlier post", match),
            CR.h(
              "div",
              { class: "cr-actions" },
              copyButton({ draft: true, text: view.draftText, createdAt: view.report.createdAt }, match)
            )
          );
        }),
        view.report.selfRepeat
          ? CR.h(
              "div",
              { class: "cr-match" },
              CR.h("p", {
                class: "cr-match-title",
                text: "Similar to your earlier post · " + CR.percent(view.report.selfRepeat.similarity) + "%"
              }),
              postFace("Your earlier post", view.report.selfRepeat)
            )
          : null,
        CR.h("p", { class: "cr-fine", text: "Nothing here blocks posting. " + CR.DISCLAIMER })
      );
    } else {
      inner = CR.h("p", { class: "cr-status cr-warn", text: view.message || "The check stopped." });
    }
    pop.append(
      CR.h(
        "section",
        { class: "cr-panel", "aria-label": "CoolerRadar draft check" },
        CR.h(
          "header",
          { class: "cr-head" },
          logo(),
          CR.h("button", {
            type: "button",
            class: "cr-ghost",
            text: "Close",
            onClick: function () {
              if (view.onClose) view.onClose();
              pop.remove();
            }
          })
        ),
        inner,
        view.type === "progress"
          ? CR.h("button", { type: "button", class: "cr-ghost", text: "Cancel", onClick: view.onCancel })
          : null,
        diagnostics(function () {
          CR.renderComposer(view);
        })
      )
    );
    return pop;
  };

  var attachedComposers = new WeakSet();

  CR.removeComposerButtons = function removeComposerButtons() {
    document.querySelectorAll(".cr-composer-anchor, .cr-composer-btn").forEach(function (node) {
      node.remove();
    });
  };

  CR.syncComposers = function syncComposers(onCheck) {
    if (window.name === "coolerradar-search") return;
    var composers = document.querySelectorAll(CR.SEL.composer);
    if (!composers.length) composers = document.querySelectorAll("[contenteditable='true'][role='textbox']");
    composers.forEach(function (box) {
      var scope = box.closest(CR.SEL.dialog) || box.closest(CR.SEL.primaryColumn) || box.parentElement;
      if (!scope) return;
      var existing = scope.querySelector(":scope > .cr-composer-btn, .cr-composer-anchor .cr-composer-btn");
      if (existing && existing.isConnected) {
        attachedComposers.add(box);
        return;
      }
      if (attachedComposers.has(box) && scope.querySelector(".cr-composer-btn")) return;
      var button = CR.h(
        "button",
        {
          type: "button",
          class: "cr-composer-btn",
          title: "Check originality",
          "aria-label": "Check originality"
        },
        CR.h("span", { class: "cr-radar", "aria-hidden": "true" })
      );
      button.addEventListener("click", function (event) {
        event.preventDefault();
        event.stopPropagation();
        onCheck(box, button);
      });
      var anchor =
        scope.querySelector(CR.SEL.postButtonInline) ||
        scope.querySelector(CR.SEL.postButton) ||
        scope.querySelector(CR.SEL.toolBar);
      if (!anchor) {
        var buttons = scope.querySelectorAll("button, [role='button']");
        for (var b = 0; b < buttons.length; b++) {
          var label = (buttons[b].innerText || buttons[b].textContent || "").replace(/\s+/g, " ").trim();
          if (label === "Post" || label === "Reply") {
            anchor = buttons[b];
            break;
          }
        }
      }
      if (anchor && anchor.parentElement) {
        var wrap = CR.h("span", { class: "cr-composer-anchor" }, button);
        anchor.parentElement.insertBefore(wrap, anchor);
      } else {
        box.insertAdjacentElement("afterend", button);
      }
      attachedComposers.add(box);
    });
  };
})();
