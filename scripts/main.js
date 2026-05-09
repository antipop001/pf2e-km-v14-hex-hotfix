/**
 * PF2e Kingmaker V14 Hex Controls Hotfix
 * --------------------------------------
 *
 * Runtime patch for pf2e-kingmaker 2.3.0 on Foundry V14, mirroring the
 * fixes proposed in upstream issue #1617:
 *   https://github.com/foundryvtt/foundryvtt-premium-content/issues/1617
 *
 * The diff there changes 5 things in pf2e-km-compiled.mjs across two
 * classes (HexHUD and HexEditor). This module reproduces those fixes at
 * runtime by patching the class prototypes, which is the only path
 * available to users on hosted services like The Forge that don't allow
 * direct file edits.
 *
 * Bugs addressed
 * --------------
 * #1  HexHUD#activate() called this._render() (V13 private API).
 * #2  ...and passed options as flat {left, top} instead of V14's
 *     {position: {left, top}} shape.
 * #3  HexHUD#setPosition() called this.element.css(), which is jQuery
 *     syntax. V14 ApplicationV2's `element` is a raw HTMLElement.
 * #4  HexEditor.DEFAULT_OPTIONS was missing `tag: "form"`. Without it,
 *     ApplicationV2 renders the editor as a <div>, the form-submit
 *     pipeline never wires up, and Save silently no-ops. THIS is the
 *     "Save doesn't persist" symptom from the bug report.
 * #5  HexHUD#clear() used this.element.hide() (jQuery) and never called
 *     this.close().
 *
 * Strategy
 * --------
 * The classes are defined inside pf2e-km-compiled.mjs and may not be
 * exported. We use three layers, fall-through:
 *
 *  1. Eager: try `import("/modules/pf2e-kingmaker/pf2e-km-compiled.mjs")`
 *     at ready. If HexHUD / HexEditor are exposed as named exports, patch
 *     prototypes immediately. Best case — no caveats.
 *
 *  2. Reactive: hook the V14 render lifecycle. The first time a HexHUD
 *     or HexEditor instance renders, grab its constructor and patch the
 *     prototype. Always works, but means the FIRST HexEditor open in a
 *     session may not save (because its tag was already chosen at
 *     element-creation time). Every subsequent open works.
 *
 *  3. Global safety net: install a `_render` shim on ApplicationV2 that
 *     forwards to `render()` and lifts flat {left, top} options into
 *     {position: {...}}. Catches any other V14-regression call sites.
 *
 * Remove this module once pf2e-kingmaker 2.3.1+ ships.
 */

const MODULE_ID = "pf2e-km-v14-hex-hotfix";

const log = (...args) =>
  console.log(
    `%c${MODULE_ID}%c |`,
    "color:#ff7f00;font-weight:bold",
    "",
    ...args,
  );
const warn = (...args) => console.warn(`${MODULE_ID} |`, ...args);

const patchedHexHUDProtos = new WeakSet();
const patchedHexEditorClasses = new WeakSet();

/* ========================================================================
 * HexHUD prototype patches (bugs #1, #2, #3, #5)
 * ====================================================================== */

/**
 * Replacement for HexHUD#setPosition — bug #3.
 * Mirrors the upstream diff exactly: ditches jQuery .css() for native
 * style assignment.
 */
function patchedSetPosition({ left, top } = {}) {
  this.element.style.left = left + "px";
  this.element.style.top = top + "px";
  this.element.style.width = "760px";
}

/**
 * Replacement for HexHUD#clear — bug #5.
 * Mirrors the upstream diff exactly: calls this.close() and drops the
 * jQuery .hide() call.
 */
function patchedClear() {
  const states = this.constructor.RENDER_STATES;
  const grid =
    game.release.generation >= 12 ? canvas.interface.grid : canvas.grid;
  grid.clearHighlightLayer("KingmakerRegion");
  this.close();
  if (this._state <= states.NONE) return;
  this._state = states.CLOSING;
  this._element = null;
  this._state = states.NONE;
}

/**
 * `_render` shim that addresses bugs #1 and #2 without having to replace
 * the entire `activate` method (whose full body is not visible in the
 * upstream diff). When the broken `activate` calls `this._render(true,
 * {left, top})`, this shim:
 *
 *   1. Forwards to the V14 `render()` API (fixes #1).
 *   2. Lifts flat {left, top, width, height} into {position: {...}}
 *      so V14 actually applies them (fixes #2).
 *
 * The shim is installed on HexHUD's prototype only — not globally — to
 * minimize blast radius. (A separate, looser global shim is also
 * installed on ApplicationV2 as a backstop; see installGlobalRenderShim.)
 */
function patchedHexRender(force, options) {
  if (typeof this.render !== "function") {
    warn("HexHUD instance has no render() method, _render shim is a no-op");
    return undefined;
  }
  const fixed = liftFlatPositionOptions(options);
  return this.render(fixed);
}

function liftFlatPositionOptions(options) {
  if (!options || typeof options !== "object") return options;
  const hasFlat =
    "left" in options ||
    "top" in options ||
    "width" in options ||
    "height" in options;
  if (!hasFlat) return options;
  if ("position" in options) return options; // already V14-shaped, leave alone

  const { left, top, width, height, ...rest } = options;
  const position = {};
  if (left !== undefined) position.left = left;
  if (top !== undefined) position.top = top;
  if (width !== undefined) position.width = width;
  if (height !== undefined) position.height = height;
  return { ...rest, position };
}

function patchHexHUD(HexHUDClass) {
  if (!HexHUDClass?.prototype) return false;
  const proto = HexHUDClass.prototype;
  if (patchedHexHUDProtos.has(proto)) return false;

  Object.defineProperty(proto, "setPosition", {
    value: patchedSetPosition,
    configurable: true,
    writable: true,
  });
  Object.defineProperty(proto, "clear", {
    value: patchedClear,
    configurable: true,
    writable: true,
  });
  Object.defineProperty(proto, "_render", {
    value: patchedHexRender,
    configurable: true,
    writable: true,
  });

  patchedHexHUDProtos.add(proto);
  log(`patched HexHUD prototype (setPosition, clear, _render)`);
  return true;
}

/* ========================================================================
 * HexEditor patches (bug #4)
 * ====================================================================== */

function patchHexEditor(HexEditorClass) {
  if (!HexEditorClass) return false;
  if (patchedHexEditorClasses.has(HexEditorClass)) return false;

  // ApplicationV2's DEFAULT_OPTIONS is a static property. Mutating it
  // affects every subsequent constructor call.
  if (HexEditorClass.DEFAULT_OPTIONS) {
    if (HexEditorClass.DEFAULT_OPTIONS.tag !== "form") {
      try {
        HexEditorClass.DEFAULT_OPTIONS.tag = "form";
        log(`patched HexEditor.DEFAULT_OPTIONS.tag = "form"`);
      } catch (err) {
        // DEFAULT_OPTIONS may be frozen — try defining a new descriptor.
        warn(`could not mutate DEFAULT_OPTIONS directly:`, err);
        try {
          const next = foundry.utils.mergeObject(
            HexEditorClass.DEFAULT_OPTIONS,
            { tag: "form" },
            { inplace: false },
          );
          Object.defineProperty(HexEditorClass, "DEFAULT_OPTIONS", {
            value: next,
            configurable: true,
            writable: true,
          });
          log(`replaced HexEditor.DEFAULT_OPTIONS with form-tagged copy`);
        } catch (err2) {
          warn(`failed to override DEFAULT_OPTIONS entirely:`, err2);
          return false;
        }
      }
    }
  } else {
    warn(`HexEditor has no DEFAULT_OPTIONS — skipping bug #4 patch`);
  }

  patchedHexEditorClasses.add(HexEditorClass);
  return true;
}

/* ========================================================================
 * Global ApplicationV2 _render safety net (bug #1, defensive)
 * ====================================================================== */

let globalShimInstalled = false;

function installGlobalRenderShim() {
  if (globalShimInstalled) return;
  const proto = foundry?.applications?.api?.ApplicationV2?.prototype;
  if (!proto) {
    warn("foundry.applications.api.ApplicationV2 not found — skipping safety net");
    return;
  }

  // Bail if anything already defines _render on the chain.
  for (let p = proto; p; p = Object.getPrototypeOf(p)) {
    if (Object.prototype.hasOwnProperty.call(p, "_render")) {
      log(`ApplicationV2 chain already defines _render on ${p.constructor?.name ?? "?"}; skipping safety net`);
      globalShimInstalled = true;
      return;
    }
  }

  Object.defineProperty(proto, "_render", {
    value: function _renderSafetyNet(force, options) {
      log(
        `safety-net _render shim invoked on ${this?.constructor?.name ?? "(anonymous)"}`,
      );
      if (typeof this.render !== "function") return undefined;
      return this.render(liftFlatPositionOptions(options));
    },
    configurable: true,
    writable: true,
    enumerable: false,
  });
  globalShimInstalled = true;
  log("installed _render safety net on ApplicationV2");
}

/* ========================================================================
 * Eager class discovery via dynamic import
 * ====================================================================== */

async function tryEagerImportPatch() {
  const km = game.modules.get("pf2e-kingmaker");
  if (!km?.active) return;

  const url = "/modules/pf2e-kingmaker/pf2e-km-compiled.mjs";
  let mod;
  try {
    mod = await import(url);
  } catch (err) {
    log(`eager import failed (${err?.message ?? err}); falling back to render hooks`);
    return;
  }

  if (!mod || typeof mod !== "object") return;
  log(
    `eager import succeeded; named exports:`,
    Object.keys(mod).join(", ") || "(none)",
  );

  if (typeof mod.HexHUD === "function") patchHexHUD(mod.HexHUD);
  if (typeof mod.HexEditor === "function") patchHexEditor(mod.HexEditor);
}

/* ========================================================================
 * Reactive patching via render hook
 * ====================================================================== */

function onAnyRender(app) {
  if (!app?.constructor?.name) return;
  const name = app.constructor.name;
  if (name === "HexHUD") {
    patchHexHUD(app.constructor);
  } else if (name === "HexEditor") {
    patchHexEditor(app.constructor);
    // The IN-FLIGHT instance has already been rendered with the wrong
    // tag, so this won't help the current modal — it's documented as
    // the "first edit may not save" caveat. But subsequent instances
    // will pick up the form tag.
  }
}

/* ========================================================================
 * Wiring
 * ====================================================================== */

Hooks.once("init", () => {
  log("init — installing ApplicationV2 _render safety net");
  installGlobalRenderShim();
});

Hooks.once("ready", async () => {
  const km = game.modules.get("pf2e-kingmaker");
  if (!km?.active) {
    warn("pf2e-kingmaker is not active — hotfix idle");
    return;
  }
  log(`pf2e-kingmaker ${km.version} detected`);
  await tryEagerImportPatch();

  // V14 fires renderApplicationV2 for every ApplicationV2 instance, plus
  // class-specific name hooks ("renderHexHUD", "renderHexEditor"). We
  // cover both.
  Hooks.on("renderApplicationV2", onAnyRender);
  Hooks.on("renderHexHUD", (app) => patchHexHUD(app.constructor));
  Hooks.on("renderHexEditor", (app) => patchHexEditor(app.constructor));
  log("render hooks armed");
});
