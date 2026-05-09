/**
 * PF2e Kingmaker V14 Hex Controls Hotfix
 * --------------------------------------
 *
 * Temporary patch for: https://github.com/foundryvtt/foundryvtt-premium-content/issues/1617
 *
 * Symptom in the field:
 *   - Toggle Hex Controls
 *   - Edit a hex, click Save
 *   - Popup does not close, data does not persist
 *   - Console spam on hover:
 *       Uncaught (in promise) TypeError: this._render is not a function
 *           at activate (pf2e-km-compiled.mjs)
 *           at #onMouseMove (pf2e-km-compiled.mjs)
 *
 * Root cause:
 *   pf2e-kingmaker 2.3.0 declares V14 compatibility but still calls the old
 *   V13-era `Application#_render` private method from at least its hex
 *   controls layer. V14's ApplicationV2 (and the rebuilt canvas layer
 *   classes) do not expose `_render` — the public API is now `render(opts)`.
 *
 * What this hotfix does:
 *   Installs a defensive `_render` shim on the base classes the failing
 *   call site is most likely to be inheriting from. The shim simply forwards
 *   to the V14 `render()` API. The shim refuses to overwrite a real
 *   `_render` if one is already present anywhere in the prototype chain, so
 *   it is safe to leave installed; remove the module once upstream
 *   pf2e-kingmaker 2.3.1+ ships the proper fix.
 *
 * Caveats:
 *   - The upstream module is shipped compiled and "protected", so we are
 *     patching by inference from the stack trace, not from source.
 *   - If a future Kingmaker patch reintroduces a real `_render` on its own
 *     class, this shim will not interfere (own properties win over the
 *     inherited shim).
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

const patched = new WeakSet();

/**
 * Install a `_render` shim on the given prototype if neither it nor any of
 * its ancestors already defines one. The shim forwards to `render()`.
 *
 * @param {object} proto    Prototype object to patch
 * @param {string} label    Human-readable label for logging
 * @returns {boolean}       true if the shim was installed
 */
function installRenderShim(proto, label) {
  if (!proto || typeof proto !== "object") return false;
  if (patched.has(proto)) return false;

  // Walk the chain — bail if any level already has _render.
  for (let p = proto; p; p = Object.getPrototypeOf(p)) {
    if (Object.prototype.hasOwnProperty.call(p, "_render")) {
      log(
        `skip ${label}: _render already defined on`,
        p.constructor?.name ?? "(anonymous)",
      );
      patched.add(proto);
      return false;
    }
  }

  Object.defineProperty(proto, "_render", {
    value: function _renderShim(...args) {
      log(
        `_render shim invoked on instance of ${
          this?.constructor?.name ?? label
        }`,
      );
      if (typeof this.render === "function") {
        return this.render(...args);
      }
      warn(
        `no render() found on ${
          this?.constructor?.name ?? label
        }; shim is a no-op`,
      );
      return undefined;
    },
    configurable: true,
    writable: true,
    enumerable: false,
  });
  patched.add(proto);
  log(`installed _render shim on ${label}`);
  return true;
}

/**
 * Patch the most likely base classes. We try multiple paths because V14
 * moved several classes into nested namespaces and some still have global
 * aliases for backwards compatibility.
 */
function patchKnownBases() {
  const tries = [
    ["ApplicationV2", foundry?.applications?.api?.ApplicationV2?.prototype],
    ["DocumentSheetV2", foundry?.applications?.api?.DocumentSheetV2?.prototype],
    [
      "InteractionLayer",
      foundry?.canvas?.layers?.InteractionLayer?.prototype ??
        globalThis.InteractionLayer?.prototype,
    ],
    [
      "CanvasLayer",
      foundry?.canvas?.layers?.CanvasLayer?.prototype ??
        globalThis.CanvasLayer?.prototype,
    ],
  ];
  for (const [label, proto] of tries) {
    try {
      installRenderShim(proto, label);
    } catch (err) {
      warn(`failed to shim ${label}:`, err);
    }
  }
}

/**
 * After the canvas comes up, walk the active layers and patch any whose
 * class name looks Kingmaker-ish. This catches subclasses that don't
 * inherit `_render` from one of the bases above.
 */
function patchKingmakerLayers() {
  if (!canvas?.layers) return;
  for (const layer of canvas.layers) {
    const name = layer?.constructor?.name ?? "";
    if (!name) continue;
    if (!/king|hex|kingdom/i.test(name)) continue;
    const proto = Object.getPrototypeOf(layer);
    try {
      installRenderShim(proto, `canvas layer ${name}`);
    } catch (err) {
      warn(`failed to shim canvas layer ${name}:`, err);
    }
  }
}

Hooks.once("init", () => {
  log("init — installing base-class _render shims");
  patchKnownBases();
});

Hooks.once("ready", () => {
  const km = game.modules.get("pf2e-kingmaker");
  if (!km?.active) {
    warn("pf2e-kingmaker is not active — nothing to patch, hotfix idle");
    return;
  }
  log(`pf2e-kingmaker ${km.version} detected; hotfix active`);
});

// canvasReady fires on every scene activation — re-scan in case the
// Stolen Lands scene installs its own layer lazily.
Hooks.on("canvasReady", () => {
  patchKingmakerLayers();
});
