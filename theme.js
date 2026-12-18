(function OneUIFullGlassTheme() {
  const BG_ID = "oneui-full-glass-bg";
  const PLAYER_WIDTH_PX = 1160;

  let wcInitialized = false;

  function ensureBgLayer() {
    if (!document.body) return null;
    let bg = document.getElementById(BG_ID);
    if (!bg) {
      bg = document.createElement("div");
      bg.id = BG_ID;
      document.body.prepend(bg);
    }
    return bg;
  }

  function syncPlayingClass() {
    const playing =
      typeof Spicetify?.Player?.isPlaying === "function"
        ? Boolean(Spicetify.Player.isPlaying())
        : Spicetify?.Player?.data?.isPaused === false;
    document.documentElement.classList.toggle("oneui-is-playing", playing);
  }

  function resolvePlatformApi(name) {
    try {
      const p = Spicetify?.Platform;
      if (!p) return null;
      if (p[name]) return p[name];
      const reg = p.Registry;
      const map = reg?._map;
      if (map && typeof map.entries === "function") {
        for (const [sym] of map.entries()) {
          if (sym?.description === name) {
            return reg.resolve(sym);
          }
        }
      }
    } catch (_) {}
    return null;
  }

  function initCustomWindowControls() {
    try {
      if (wcInitialized) return true;
      if (!/Windows/i.test(navigator.userAgent)) return true;
      const nativeApi = resolvePlatformApi("NativeAPI");
      const focusApi = resolvePlatformApi("FocusMainWindowAPI");
      const focusClient = focusApi?._windowStateClient;
      const uiClient = nativeApi?._updateUiClient;
      if (
        !nativeApi ||
        !focusClient ||
        typeof nativeApi.setWindowButtonsVisibility !== "function" ||
        typeof uiClient?.updateTitlebarHeight !== "function"
      ) {
        return false;
      }

      wcInitialized = true;
      const WC_ID = "oneui-window-controls";
      const WC_CLASS = "oneui-custom-wc";
      let winState = "normal";
      let spotifyShows = true;

      const proto = Object.getPrototypeOf(nativeApi);
      if (proto && !proto.__oneuiPatched && typeof proto.setWindowButtonsVisibility === "function") {
        const origVis = proto.setWindowButtonsVisibility;
        proto.setWindowButtonsVisibility = function (show) {
          spotifyShows = !!show;
          syncControls();
          return Promise.resolve();
        };
        proto.__oneuiPatched = true;
        origVis.call(nativeApi, false).catch?.(() => {});
      } else {
        nativeApi.setWindowButtonsVisibility(false).catch?.(() => {});
      }
      uiClient.setButtonsVisibility?.({ showButtons: false })?.catch?.(() => {});

      const uiProto = Object.getPrototypeOf(uiClient);
      if (uiProto && !uiProto.__oneuiPatched && typeof uiProto.updateTitlebarHeight === "function") {
        const origHeight = uiProto.updateTitlebarHeight;
        uiProto.updateTitlebarHeight = function (req) {
          return origHeight.call(this, { ...req, height: 1 });
        };
        uiProto.__oneuiPatched = true;
        origHeight.call(uiClient, { height: 1 }).catch?.(() => {});
      } else {
        uiClient.updateTitlebarHeight({ height: 1 }).catch?.(() => {});
      }

      function makeBtn(kind, label, onClick) {
        const b = document.createElement("button");
        b.type = "button";
        b.className = `oneui-wc-btn oneui-wc-${kind}`;
        b.setAttribute("aria-label", label);
        b.title = label;
        b.tabIndex = -1;
        b.addEventListener("click", (e) => {
          e.stopPropagation();
          try {
            onClick();
          } catch (_) {}
        });
        return b;
      }

      function ensureWc() {
        let wrap = document.getElementById(WC_ID);
        if (!wrap && document.body) {
          wrap = document.createElement("div");
          wrap.id = WC_ID;
          const minBtn = makeBtn("min", "Minimize", () => focusClient.setWindowState?.({ state: 3 }));
          const maxBtn = makeBtn("max", "Maximize", () =>
            focusClient.setWindowState?.({ state: winState === "maximized" ? 1 : 2 })
          );
          const closeBtn = makeBtn("close", "Close", async () => {
            try {
              const settingsApi = resolvePlatformApi("SettingsAPI");
              const shouldMinimize = await settingsApi?.startupBehaviour?.closeToTray?.getValue?.();
              if (shouldMinimize) {
                try {
                  await focusClient.setWindowState?.({ state: 4 });
                } catch (_) {
                  focusClient.setWindowState?.({ state: 3 });
                }
                return;
              }
            } catch (_) {}
            focusClient.closeWindow?.({});
          });
          wrap.append(minBtn, maxBtn, closeBtn);
          document.body.appendChild(wrap);
        }
        return wrap;
      }

      function syncControls() {
        const wrap = ensureWc();
        if (!wrap) return;
        const hidden = !spotifyShows || document.fullscreenElement !== null;
        wrap.hidden = hidden;
        const maxBtn = wrap.querySelector(".oneui-wc-max");
        if (maxBtn) {
          const isMax = winState === "maximized";
          maxBtn.dataset.maximized = isMax ? "1" : "0";
          maxBtn.setAttribute("aria-label", isMax ? "Restore" : "Maximize");
          maxBtn.title = isMax ? "Restore" : "Maximize";
        }
        document.documentElement.classList.toggle(WC_CLASS, !hidden);
      }

      const STATES = { 1: "normal", 2: "maximized", 3: "minimized", 4: "hidden" };
      const takeState = (msg) => {
        const next = STATES[msg?.state];
        if (next && next !== winState) {
          winState = next;
          syncControls();
        }
      };

      focusClient.getWindowState?.({}).then?.(takeState, () => {});
      focusClient.subscribeWindowState?.({}, takeState);

      document.addEventListener("fullscreenchange", () => {
        syncControls();
        setTimeout(() => uiClient.setButtonsVisibility?.({ showButtons: false })?.catch?.(() => {}), 150);
      });

      syncControls();
      return true;
    } catch (_) {
      return false;
    }
  }

  let lastClockKey = "";
  let lastClockMinute = -1;
  let lastMarqueeHost = null;
  let cachedLocale = "";
  let cachedTimeFmt = null;
  let cachedDayFmt = null;
  let cachedDateFmt = null;

  function syncRow1Marquee(host) {
    if (!host) return;
    host.querySelectorAll(".view-homeShortcutsGrid-name").forEach((el) => {
      if (el.classList.contains("oneui-marquee")) return;
      const card = el.closest(".view-homeShortcutsGrid-shortcut");
      const box = el.closest(".view-homeShortcutsGrid-nameWrapper") || el.parentElement;
      const maxW = card ? card.clientWidth - 16 : (box?.clientWidth || el.clientWidth);
      if (el.scrollWidth > maxW + 1 || el.scrollWidth > el.clientWidth + 1) {
        el.classList.add("oneui-marquee");
      }
    });
  }

  function syncHomeClock() {
    try {
      const now = new Date();
      const minuteBucket = Math.floor(now.getTime() / 60000);
      let widget = document.getElementById("oneui-home-clock");
      if (widget && widget.isConnected && minuteBucket === lastClockMinute && lastClockKey) {
        return true;
      }

      const host = document.querySelector('[data-testid="home-page"] .view-homeShortcutsGrid-shortcuts');
      if (!host) return false;

      if (host !== lastMarqueeHost) {
        syncRow1Marquee(host);
        lastMarqueeHost = host;
      }

      if (!widget || widget.parentElement !== host) {
        if (!widget) {
          widget = document.createElement("div");
          widget.id = "oneui-home-clock";

          const timeWrap = document.createElement("div");
          timeWrap.className = "oneui-clock-time-wrap";

          const timeEl = document.createElement("span");
          timeEl.className = "oneui-clock-time";

          const ampmEl = document.createElement("span");
          ampmEl.className = "oneui-clock-ampm";

          timeWrap.append(timeEl, ampmEl);

          const divider = document.createElement("span");
          divider.className = "oneui-clock-divider";

          const dateWrap = document.createElement("div");
          dateWrap.className = "oneui-clock-date-wrap";

          const dayEl = document.createElement("span");
          dayEl.className = "oneui-clock-day";

          const dateEl = document.createElement("span");
          dateEl.className = "oneui-clock-date";

          const vis = document.createElement("div");
          vis.className = "oneui-clock-visualizer";
          for (let i = 0; i < 4; i++) {
            const wave = document.createElement("span");
            wave.className = "oneui-vis-wave";
            vis.appendChild(wave);
          }

          dateWrap.append(dayEl, dateEl);
          widget.append(timeWrap, divider, dateWrap, vis);
        } else if (!widget.querySelector(".oneui-clock-visualizer")) {
          const vis = document.createElement("div");
          vis.className = "oneui-clock-visualizer";
          for (let i = 0; i < 4; i++) {
            const wave = document.createElement("span");
            wave.className = "oneui-vis-wave";
            vis.appendChild(wave);
          }
          widget.appendChild(vis);
        }
        host.appendChild(widget);
        lastClockKey = "";
      }

      const locale = window.Spicetify?.Locale?.getLocale?.() || document.documentElement.lang || navigator.language || "";
      if (locale !== cachedLocale || !cachedTimeFmt) {
        cachedLocale = locale;
        const loc = locale || undefined;
        cachedTimeFmt = new Intl.DateTimeFormat(loc, { hour: "numeric", minute: "2-digit" });
        cachedDayFmt = new Intl.DateTimeFormat(loc, { weekday: "long" });
        cachedDateFmt = new Intl.DateTimeFormat(loc, { month: "long", day: "numeric" });
      }
      const parts = cachedTimeFmt.formatToParts(now);
      const hrPart = parts.find((p) => p.type === "hour")?.value || String(now.getHours());
      const minPart = parts.find((p) => p.type === "minute")?.value || String(now.getMinutes()).padStart(2, "0");
      const ampm = (parts.find((p) => p.type === "dayPeriod")?.value || "").toUpperCase();
      const timeStr = `${hrPart}:${minPart}`;
      const rawDay = cachedDayFmt.format(now);
      const dayStr = rawDay ? rawDay.charAt(0).toLocaleUpperCase(locale || undefined) + rawDay.slice(1) : rawDay;
      const dateStr = cachedDateFmt.format(now);
      const key = `${timeStr}|${ampm}|${dayStr}|${dateStr}`;
      lastClockMinute = minuteBucket;
      if (key === lastClockKey) return true;
      lastClockKey = key;

      widget.querySelector(".oneui-clock-time").textContent = timeStr;
      widget.querySelector(".oneui-clock-ampm").textContent = ampm;
      widget.querySelector(".oneui-clock-day").textContent = dayStr;
      widget.querySelector(".oneui-clock-date").textContent = dateStr;
      return true;
    } catch (_) {
      return false;
    }
  }

  function openUpdatesModal() {
    let overlay = document.getElementById("oneui-updates-modal");
    if (!overlay) {
      overlay = document.createElement("div");
      overlay.id = "oneui-updates-modal";
      overlay.addEventListener("click", (e) => {
        if (e.target === overlay) overlay.hidden = true;
      });

      const card = document.createElement("div");
      card.className = "oneui-updates-card";

      const titleRow = document.createElement("div");
      titleRow.className = "oneui-updates-header";
      const h = document.createElement("span");
      h.textContent = "Block Spotify Auto-Updates (Windows)";
      const closeBtn = document.createElement("button");
      closeBtn.type = "button";
      closeBtn.className = "oneui-updates-close";
      closeBtn.textContent = "×";
      closeBtn.addEventListener("click", () => {
        overlay.hidden = true;
      });
      titleRow.append(h, closeBtn);

      const note = document.createElement("p");
      note.className = "oneui-updates-note";
      note.textContent =
        "Note: Spotify updates run at the Windows OS level, so themes cannot toggle them from inside the app. " +
        "Paste either command below into Windows PowerShell (no Admin needed) to block or re-enable updates anytime.";

      const blockCmd =
        '$u="$env:LOCALAPPDATA\\Spotify\\Update"; Remove-Item $u -Recurse -Force -EA 0; New-Item -ItemType Directory -Force $u | Out-Null; icacls $u /deny "$($env:USERNAME):(OI)(CI)W"';
      const unblockCmd =
        '$u="$env:LOCALAPPDATA\\Spotify\\Update"; icacls $u /remove:d "$env:USERNAME"; Remove-Item $u -Recurse -Force -EA 0';

      function makeBlock(labelText, cmdText) {
        const wrap = document.createElement("div");
        wrap.className = "oneui-updates-block";

        const head = document.createElement("div");
        head.className = "oneui-updates-label";
        const lbl = document.createElement("span");
        lbl.textContent = labelText;
        const copyBtn = document.createElement("button");
        copyBtn.type = "button";
        copyBtn.className = "oneui-updates-copy";
        copyBtn.textContent = "Copy";
        copyBtn.addEventListener("click", () => {
          navigator.clipboard?.writeText?.(cmdText)?.catch?.(() => {});
          copyBtn.textContent = "Copied!";
          setTimeout(() => {
            copyBtn.textContent = "Copy";
          }, 1500);
        });
        head.append(lbl, copyBtn);

        const code = document.createElement("pre");
        code.className = "oneui-updates-code";
        code.textContent = cmdText;

        wrap.append(head, code);
        return wrap;
      }

      card.append(
        titleRow,
        note,
        makeBlock("Block Spotify Updates (PowerShell)", blockCmd),
        makeBlock("Unblock & Allow Updates Again (PowerShell)", unblockCmd)
      );
      overlay.appendChild(card);
      document.body.appendChild(overlay);
    }
    overlay.hidden = false;
  }

  function ensureTopLeftMenuButton() {
    try {
      const container =
        document.querySelector(".Root__globalNav .main-globalNav-historyButtonsContainer") ||
        document.querySelector(".Root__globalNav");
      if (!container) return false;
      let btn = document.getElementById("oneui-menu-btn");
      let menu = document.getElementById("oneui-app-menu");
      if (!menu) {
        menu = document.createElement("div");
        menu.id = "oneui-app-menu";
        menu.hidden = true;
        const actions = [
          ["Settings", () => Spicetify?.Platform?.History?.push?.("/preferences")],
          ["Reload Spotify", () => location.reload()],
          [
            "Fullscreen",
            () => {
              if (document.fullscreenElement) document.exitFullscreen?.();
              else document.documentElement.requestFullscreen?.();
            }
          ],
          ["Block Spotify Updates", openUpdatesModal]
        ];
        actions.forEach(([label, fn]) => {
          const item = document.createElement("button");
          item.type = "button";
          item.textContent = label;
          item.addEventListener("click", (e) => {
            e.stopPropagation();
            menu.hidden = true;
            try { fn(); } catch (_) {}
          });
          menu.appendChild(item);
        });
        const hint = document.createElement("div");
        hint.className = "oneui-menu-hint";
        hint.textContent = "Tip: Press Alt for File/Edit menu";
        menu.appendChild(hint);
        document.body.appendChild(menu);
        const closeMenuOutside = (e) => {
          if (menu.hidden) return;
          const target = e.target;
          const liveBtn = document.getElementById("oneui-menu-btn");
          if (menu.contains(target) || liveBtn?.contains?.(target)) return;
          menu.hidden = true;
        };
        window.addEventListener("pointerdown", closeMenuOutside, true);
        window.addEventListener("keydown", (e) => {
          if (e.key === "Escape" && !menu.hidden) menu.hidden = true;
        }, true);
      }
      if (!btn) {
        btn = document.createElement("button");
        btn.id = "oneui-menu-btn";
        btn.type = "button";
        btn.setAttribute("aria-label", "Menu");
        btn.title = "Menu";
        btn.innerHTML =
          '<svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">' +
          '<circle cx="5" cy="12" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="19" cy="12" r="2"/>' +
          "</svg>";
        btn.addEventListener("click", (e) => {
          e.stopPropagation();
          menu.hidden = !menu.hidden;
        });
      }
      if (btn.parentElement !== container) {
        container.prepend(btn);
      }
      return true;
    } catch (_) {
      return false;
    }
  }

  function bootstrap() {
    if (!window.Spicetify?.Player?.addEventListener || !document.body) {
      setTimeout(bootstrap, 200);
      return;
    }

    ensureBgLayer();
    document.documentElement.style.setProperty("--oneui-player-width", `${PLAYER_WIDTH_PX}px`);
    syncHomeClock();
    ensureTopLeftMenuButton();

    const syncFullscreenOverlay = () => {
      const npb = document.querySelector(".Root__now-playing-bar");
      if (!npb) {
        document.documentElement.classList.remove("oneui-fullscreen-active");
        return;
      }
      const npbStyle = getComputedStyle(npb);
      const rect = npb.getBoundingClientRect();
      const hiddenBar =
        npbStyle.display === "none" ||
        npbStyle.visibility === "hidden" ||
        npbStyle.opacity === "0" ||
        rect.height === 0;
      let coveredByOverlay = false;
      if (!hiddenBar && rect.width > 0 && rect.height > 0) {
        const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
        coveredByOverlay = Boolean(
          hit &&
          hit !== document.documentElement &&
          hit !== document.body &&
          !npb.contains(hit) &&
          !hit.contains(npb)
        );
      }
      document.documentElement.classList.toggle("oneui-fullscreen-active", hiddenBar || coveredByOverlay);
    };
    let overlaySyncTimers = [];
    const scheduleOverlaySync = () => {
      for (const id of overlaySyncTimers) clearTimeout(id);
      const maybeOverlay =
        document.documentElement.classList.contains("oneui-fullscreen-active") ||
        Boolean(document.fullscreenElement || document.querySelector("#SpicyLyricsPage, .SpicyLyricsPage, .SpicyLyricsScrollContainer, .BeautifulLyricsPage"));
      const delays = maybeOverlay ? [80, 250, 550] : [100];
      overlaySyncTimers = delays.map((ms) => setTimeout(syncFullscreenOverlay, ms));
    };
    syncFullscreenOverlay();
    let historyBound = false;
    function bindHistoryListeners() {
      if (historyBound) return true;
      const history = Spicetify?.Platform?.History;
      if (!history?.listen) return false;
      historyBound = true;
      try { history.listen(scheduleOverlaySync); } catch (_) {}
      try {
        history.listen(() => {
          ensureBgLayer();
          if (!wcInitialized) initCustomWindowControls();
          ensureHomeClockInstant();
        });
      } catch (_) {}
      return true;
    }

    document.addEventListener("fullscreenchange", scheduleOverlaySync);
    document.addEventListener("click", scheduleOverlaySync, true);
    document.addEventListener("keydown", (e) => { if (e.key === "Escape") scheduleOverlaySync(); }, true);

    Spicetify.Player.addEventListener("songchange", syncPlayingClass);
    Spicetify.Player.addEventListener("onplaypause", syncPlayingClass);
    syncPlayingClass();
    initCustomWindowControls();

    if (Spicetify?.Events?.platformLoaded?.on) {
      Spicetify.Events.platformLoaded.on(() => {
        initCustomWindowControls();
        bindHistoryListeners();
        syncHomeClock();
      });
    }

    let homeObserver = null;
    let homeObserverTimer = null;
    let homeBurstTimers = [];
    function stopHomeClockWatch() {
      if (homeObserver) {
        homeObserver.disconnect();
        homeObserver = null;
      }
      if (homeObserverTimer) {
        clearTimeout(homeObserverTimer);
        homeObserverTimer = null;
      }
      if (homeBurstTimers.length) {
        homeBurstTimers.forEach((id) => clearTimeout(id));
        homeBurstTimers = [];
      }
    }
    function ensureHomeClockInstant() {
      stopHomeClockWatch();
      if (syncHomeClock()) return;
      const root = document.querySelector(".Root__main-view") || document.body;
      if (!root) return;
      homeObserver = new MutationObserver(() => {
        if (syncHomeClock()) stopHomeClockWatch();
      });
      homeObserver.observe(root, { childList: true, subtree: true });
      [16, 50, 120, 250, 500].forEach((ms) => {
        homeBurstTimers.push(setTimeout(() => {
          if (syncHomeClock()) stopHomeClockWatch();
        }, ms));
      });
      homeObserverTimer = setTimeout(stopHomeClockWatch, 3500);
    }

    bindHistoryListeners();

    let checks = 0;
    function waitForReady() {
      if (!wcInitialized) initCustomWindowControls();
      if (!historyBound) bindHistoryListeners();
      syncHomeClock();
      if ((wcInitialized && historyBound && ensureTopLeftMenuButton()) || checks++ >= 50) return;
      setTimeout(waitForReady, 200);
    }
    waitForReady();

    setInterval(() => {
      if (document.visibilityState !== "hidden") {
        syncPlayingClass();
        syncHomeClock();
      }
    }, 15000);
  }

  bootstrap();
})();
