(function () {
  "use strict";

  var CFG = (typeof window !== "undefined" && window.ZBAF_DUAL) ? window.ZBAF_DUAL : null;
  if (!CFG) return;

  /* ---------------- Logging ---------------- */
  function dlog() {
    if (CFG && CFG.debug && typeof console !== "undefined") {
      // eslint-disable-next-line prefer-rest-params
      console.log.apply(console, ["[AF-ZB]"].concat([].slice.call(arguments)));
    }
  }

  dlog("Boot start.", { keys: { AU: !!(CFG.keys && CFG.keys.AU), NZ: !!(CFG.keys && CFG.keys.NZ) }, selectors: CFG.selectors });

  /* ---------------- Selector helpers ---------------- */
  function firstEl(selectorList, root) {
    if (!selectorList) return null;
    var sels = selectorList.split(",").map(function (s) { return s.trim(); }).filter(Boolean);
    root = root || document;
    for (var i = 0; i < sels.length; i++) {
      try {
        var el = root.querySelector(sels[i]);
        if (el) return el;
      } catch (e) {
        dlog("Invalid selector skipped:", sels[i], e && e.message);
      }
    }
    return null;
  }
  function matchesAny(el, selectorList) {
    if (!el || !selectorList) return false;
    var sels = selectorList.split(",").map(function (s) { return s.trim(); }).filter(Boolean);
    for (var i = 0; i < sels.length; i++) {
      try { if (el.matches(sels[i])) return true; } catch (e) {}
    }
    return false;
  }

  /* ---------------- React/Vue-safe setter ---------------- */
  function updateReactField(selector, value, options) {
    options = options || {};
    var triggerChange = (options.triggerChange !== false);
    var triggerBlur   = (options.triggerBlur   !== false);
    var delay         = options.delay || 0;

    var field = document.querySelector(selector);
    if (!field) { dlog("Field not found:", selector); return false; }

    try {
      var proto = (field instanceof HTMLTextAreaElement)
        ? window.HTMLTextAreaElement.prototype
        : window.HTMLInputElement.prototype;
      var desc = Object.getOwnPropertyDescriptor(proto, "value");
      if (desc && typeof desc.set === "function") {
        desc.set.call(field, value);
      } else {
        field.value = value;
      }
    } catch (_) {
      field.value = value;
    }

    var dispatch = function () {
      field.dispatchEvent(new Event("input",  { bubbles: true }));
      if (triggerChange) field.dispatchEvent(new Event("change", { bubbles: true }));
      if (triggerBlur)   field.dispatchEvent(new Event("blur",   { bubbles: true }));
      field.setAttribute("aria-invalid", "false");
    };
    delay > 0 ? setTimeout(dispatch, delay) : dispatch();
    return true;
  }

  /* ---------------- AF script loader ---------------- */
  var afLoadPromise = null;
  function loadAF() {
    if (afLoadPromise) return afLoadPromise;
    afLoadPromise = new Promise(function (resolve, reject) {
      if (window.AddressFinder && window.AddressFinder.Widget) return resolve();
      var s = document.createElement("script");
      s.src = "https://api.addressfinder.io/assets/v3/widget.js";
      s.async = true;
      s.onload = function(){ dlog("AddressFinder script loaded."); resolve(); };
      s.onerror = function () { dlog("AddressFinder load error"); reject(new Error("AddressFinder load error")); };
      document.head.appendChild(s);
    });
    return afLoadPromise;
  }

  /* ---------------- Dual-country widget binding ---------------- */
  var OBS = { mo: null, active: false };        // document-level observer (stops after first bind)
  var WIDGETS = { AU: null, NZ: null };
  var ADDRESS_EL = null;

  var COUNTRY_EL = null;                         // the actual <select name="countryCode"> element
  var countryMO = null;                          // mutation observer bound to COUNTRY_EL only
  var COUNTRY_LAST = "";                         // last known value
  var POLLER = null;                             // poll fallback timer

  function disconnectObserver(reason) {
    if (OBS.mo && OBS.active) {
      OBS.mo.disconnect();
      OBS.active = false;
      dlog("MutationObserver disconnected (" + reason + ").");
    }
  }

  function attachHandlers(widget, cc) {
    if (!widget) return;

    var onSelect = function (full, meta) {
      var state   = meta.state_territory || meta.region || "";
      var suburb  = meta.locality_name || meta.city || "";
      var post    = meta.postcode || "";
      var line1   = meta.address_line_1;
      if (!line1) {
        var n1 = meta.street_number_1, n2 = meta.street_number_2;
        var street_number = (n2 == null || n2 === "") ? (n1 || "") : (n1 + " - " + n2);
        var street_name_full = (meta.street_name || "") + (meta.street_type ? (" " + meta.street_type) : "");
        line1 = (street_number ? (street_number + " ") : "") + street_name_full;
      }
      var line2 = meta.address_line_2 || "";

      dlog(cc + " result:select", { line1: line1, line2: line2, suburb: suburb, state: state, postcode: post });

      updateReactField(CFG.selectors.address,  line1);
      if (CFG.selectors.address2) updateReactField(CFG.selectors.address2, line2);
      if (CFG.selectors.suburb)   updateReactField(CFG.selectors.suburb,   suburb);
      if (CFG.selectors.state)    updateReactField(CFG.selectors.state,    state);
      if (CFG.selectors.postcode) updateReactField(CFG.selectors.postcode, post);
    };

    widget.on("result:select", onSelect);
    widget.on("address:select", onSelect);

    if (CFG.debug) {
      widget.on("search:opened", function () { dlog(cc + " search opened"); });
      widget.on("search:closed", function () { dlog(cc + " search closed"); });
    }
  }

  function readCountryValue() {
    var v = "";
    if (COUNTRY_EL) {
      v = (COUNTRY_EL.tagName === "SELECT") ? COUNTRY_EL.value : (COUNTRY_EL.value || COUNTRY_EL.getAttribute("value") || "");
    }
    v = (v || "").toUpperCase();
    if (v !== "AU" && v !== "NZ") return ""; // unknown/unsupported
    return v;
  }

  function applyCountryEnablement(reason) {
    var c = readCountryValue();

    // Explicit, human-friendly logs for troubleshooting
    if (c) {
      dlog("Country change detected in UI → " + c + ". Switching widgets. (" + (reason || "n/a") + ")");
    } else {
      dlog("Country unknown; will use temporary fallback if available. (" + (reason || "n/a") + ")");
    }

    if (!c) {
      // Disable both first
      if (WIDGETS.AU && typeof WIDGETS.AU.disable === "function") { WIDGETS.AU.disable(); dlog("[switch] AU.disable()"); }
      if (WIDGETS.NZ && typeof WIDGETS.NZ.disable === "function") { WIDGETS.NZ.disable(); dlog("[switch] NZ.disable()"); }
      // Temporary fallback so typing still shows suggestions
      var fallback = (CFG.keys && CFG.keys.AU) ? "AU" : ((CFG.keys && CFG.keys.NZ) ? "NZ" : "");
      if (fallback && WIDGETS[fallback] && typeof WIDGETS[fallback].enable === "function") {
        WIDGETS[fallback].enable();
        dlog("[switch] Country unknown → temporary fallback enabled:", fallback);
      } else {
        dlog("[switch] No suitable fallback widget available.");
      }
      return;
    }

    // Switch deterministically
    if (WIDGETS.AU && typeof WIDGETS.AU.enable === "function") {
      if (c === "AU") { WIDGETS.AU.enable(); dlog("[switch] AU.enable()"); }
      else { WIDGETS.AU.disable(); dlog("[switch] AU.disable()"); }
    } else if (c === "AU") {
      dlog("[switch] AU widget missing (no AU key?)");
    }

    if (WIDGETS.NZ && typeof WIDGETS.NZ.enable === "function") {
      if (c === "NZ") { WIDGETS.NZ.enable(); dlog("[switch] NZ.enable()"); }
      else { WIDGETS.NZ.disable(); dlog("[switch] NZ.disable()"); }
    } else if (c === "NZ") {
      dlog("[switch] NZ widget missing (no NZ key?)");
    }

    dlog("[switch] Country set to:", c, "(AU.enabled?", !!(WIDGETS.AU && c === "AU"), "NZ.enabled?", !!(WIDGETS.NZ && c === "NZ"), ")");
  }

  /* ---------- Stronger country detection: direct listeners + MO + poll ---------- */
  function attachCountryWatchers(el) {
    if (!el) return;
    if (el.dataset && el.dataset.afZbCountryWired === "1") return;

    el.dataset.afZbCountryWired = "1";
    COUNTRY_EL = el;
    COUNTRY_LAST = readCountryValue();
    dlog("Country element found:", el, "initial value:", COUNTRY_LAST || "(none)");

    var onUIChange = function () {
      var v = readCountryValue();
      if (v !== COUNTRY_LAST) {
        COUNTRY_LAST = v;
        applyCountryEnablement("ui change");
      } else {
        dlog("Country UI event but value unchanged:", v || "(none)");
      }
    };

    el.addEventListener("change", onUIChange);
    el.addEventListener("input", onUIChange);

    // jQuery fallback, if present (covers some frameworks)
    if (window.jQuery && window.jQuery.fn && window.jQuery(el).length) {
      try {
        window.jQuery(el).on("change.afZb input.afZb", onUIChange);
        dlog("jQuery listeners attached to country field.");
      } catch (_) {}
    }

    // Observe attribute/child changes on the select (covers programmatic changes)
    try {
      countryMO = new MutationObserver(function () {
        var v = readCountryValue();
        if (v !== COUNTRY_LAST) {
          COUNTRY_LAST = v;
          dlog("Country MutationObserver detected change →", v || "(none)");
          applyCountryEnablement("mutation");
        }
      });
      countryMO.observe(el, { attributes: true, attributeFilter: ["value"], childList: true, subtree: true });
      dlog("Country MutationObserver attached.");
    } catch (e) {
      dlog("Country MutationObserver error:", e && e.message);
    }

    // Poll fallback (final safety net for silent programmatic changes)
    if (!POLLER) {
      POLLER = setInterval(function () {
        var v = readCountryValue();
        if (v !== COUNTRY_LAST) {
          COUNTRY_LAST = v;
          dlog("Country poll detected change →", v || "(none)");
          applyCountryEnablement("poll");
        }
      }, 500);
      dlog("Country poll started (500ms).");
    }

    // Apply once on attach
    applyCountryEnablement("attach");
  }

  function wireCountryDelegates() {
    // Delegated listeners — in case the element is replaced later
    document.addEventListener("change", function (e) {
      if (matchesAny(e.target, CFG.selectors.country) || matchesAny(e.target, 'select[name="countryCode"]')) {
        attachCountryWatchers(e.target);
      }
    }, true);
    document.addEventListener("input", function (e) {
      if (matchesAny(e.target, CFG.selectors.country) || matchesAny(e.target, 'select[name="countryCode"]')) {
        attachCountryWatchers(e.target);
      }
    }, true);
    dlog("Country delegates wired for selectors:", CFG.selectors.country, "and hard-coded fallback select[name=\"countryCode\"]");
  }

  /* ---------------- Create widgets on the address field ---------------- */
  function bindWidgetsIfPossible(root) {
    var addr = ADDRESS_EL || firstEl(CFG.selectors.address, root);
    if (!addr) { dlog("No address field found yet for:", CFG.selectors.address); return false; }
    ADDRESS_EL = addr;

    if (!ADDRESS_EL.dataset.afZbBound) {
      ADDRESS_EL.dataset.afZbBound = "1";

      var auKey = CFG.keys && CFG.keys.AU ? CFG.keys.AU : "";
      var nzKey = CFG.keys && CFG.keys.NZ ? CFG.keys.NZ : "";

      if (auKey) {
        WIDGETS.AU = new AddressFinder.Widget(
          ADDRESS_EL, auKey, "AU",
          (CFG.afOptions && CFG.afOptions.AU) ? CFG.afOptions.AU : {}
        );
        attachHandlers(WIDGETS.AU, "AU");
        dlog("AU widget created.");
      } else {
        dlog("No AU key provided; AU widget not created.");
      }

      if (nzKey) {
        WIDGETS.NZ = new AddressFinder.Widget(
          ADDRESS_EL, nzKey, "NZ",
          (CFG.afOptions && CFG.afOptions.NZ) ? CFG.afOptions.NZ : {}
        );
        attachHandlers(WIDGETS.NZ, "NZ");
        dlog("NZ widget created.");
      } else {
        dlog("No NZ key provided; NZ widget not created.");
      }

      // Find/attach country watchers
      var countryEl = firstEl(CFG.selectors.country) || firstEl('select[name="countryCode"]');
      if (countryEl) attachCountryWatchers(countryEl);
      else dlog("Country element not found yet; will rely on delegates & poll.");

      dlog("Widget(s) created for:", CFG.selectors.address);
      return true;
    }
    return false;
  }

  /* ---------------- Boot logic ---------------- */
  function ensureObserver() {
    if (OBS.active) return;
    try {
      OBS.mo = new MutationObserver(function (muts) {
        var created = false;
        muts.forEach(function (m) {
          if (!m.addedNodes || !m.addedNodes.length) return;
          for (var i = 0; i < m.addedNodes.length; i++) {
            var node = m.addedNodes[i];
            if (!(node instanceof Element)) continue;
            if (bindWidgetsIfPossible(node)) created = true;
          }
        });
        if (created) disconnectObserver("first bind via mutation");
      });
      OBS.mo.observe(document.documentElement, { childList: true, subtree: true });
      OBS.active = true;
      dlog("MutationObserver attached.");
    } catch (e) {
      dlog("MutationObserver not available:", e && e.message);
    }
  }

  function initOnce() {
    var created = bindWidgetsIfPossible(document);
    if (created) disconnectObserver("widgets created (initOnce)");
  }

  // Focus-based binding for very-late mounts (does not re-enable the document observer)
  document.addEventListener("focusin", function (e) {
    if (matchesAny(e.target, CFG.selectors.address)) {
      if (!(e.target.dataset && e.target.dataset.afZbBound === "1")) {
        dlog("Address field focused; late bind attempt.");
        loadAF().then(function () {
          ADDRESS_EL = e.target;
          var created = bindWidgetsIfPossible(document);
          if (created) disconnectObserver("widgets created (focus)");
        });
      }
    }
  }, true);

  function retryInit(times, delay) {
    var attempt = 0;
    function tick() {
      attempt++;
      dlog("Retry attempt:", attempt);
      initOnce();
      if (attempt < times) setTimeout(tick, delay);
    }
    tick();
  }

  function boot() {
    wireCountryDelegates();
    ensureObserver();
    return loadAF().then(function () {
      initOnce();
      retryInit(6, 500);
    });
  }

  // Manual public bootstrap (idempotent)
  window.initAddressFinder = function () {
    dlog("Manual initAddressFinder() called.");
    return boot();
  };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
})();