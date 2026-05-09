# CLAUDE.md

Context file for working on this module in Claude Code.

## What this is

`pf2e-km-v14-hex-hotfix` — a tiny, disposable Foundry VTT module that
runtime-patches the broken hex controls in **pf2e-kingmaker 2.3.0** on
**Foundry V14**. Intended lifespan: until upstream ships 2.3.1+ with the
real fix, then delete.

This module exists because hosted Foundry services (especially **The
Forge**) don't permit direct edits to installed module files. Self-hosted
users could just apply the patch from issue #1617 to
`pf2e-km-compiled.mjs` directly — and that's still the cleanest path on a
local install — but for Forge users the only option is a side-loaded
module installed via manifest URL.

## Upstream bug

- **Issue:** https://github.com/foundryvtt/foundryvtt-premium-content/issues/1617
- **Filed by:** BernhardPosselt (also maintains `pf2e-kingmaker-tools`)
- **Filed:** May 5, 2026
- **Patch:** A diff was posted in the comments. It changes 5 things in
  `pf2e-km-compiled.mjs` across two classes (`HexHUD` and `HexEditor`).

### The 5 bugs in the diff

| # | Method | Issue | Fix |
|---|---|---|---|
| 1 | `HexHUD#activate` | Calls `this._render(true, options)` (V13 private API) | Call `this.render(true, options)` |
| 2 | `HexHUD#activate` | Passes `options` as flat `{left, top}` | Wrap as `{position: {left, top}}` |
| 3 | `HexHUD#setPosition` | Uses jQuery `this.element.css({...})` | Use native `this.element.style.left/top/width` |
| 4 | `HexEditor.DEFAULT_OPTIONS` | Missing `tag: "form"` — element renders as `<div>`, form pipeline never wires up | Add `tag: "form"` |
| 5 | `HexHUD#clear` | Uses jQuery `this.element.hide()`; never calls `close()` | Call `this.close()`, drop the `.hide()` |

Bug #4 is what causes the "Save doesn't persist" symptom. Bug #1 is
what causes the visible `TypeError` console spam.

## How the runtime patch works

Three layers, fall-through:

### Layer 1 — eager class discovery

At `ready`, attempt:

```js
const mod = await import("/modules/pf2e-kingmaker/pf2e-km-compiled.mjs");
```

Browsers cache ES module imports by URL, so this returns the same
module instance pf2e-kingmaker itself imported. If `mod.HexHUD` and
`mod.HexEditor` are exposed as named exports, we patch their prototypes
immediately — best case, no caveats.

### Layer 2 — reactive render hooks

If the eager import doesn't expose the classes (compiled bundle without
named exports), fall back to:

```js
Hooks.on("renderApplicationV2", onAnyRender);
Hooks.on("renderHexHUD", ...);
Hooks.on("renderHexEditor", ...);
```

When the first instance renders, grab `app.constructor` and patch the
prototype. Caveat: the **first** HexEditor open in a session won't save,
because the element was created with the wrong tag before our hook ran.
Every subsequent edit works.

### Layer 3 — global ApplicationV2 safety net

Defensively install a `_render` shim on `ApplicationV2.prototype` that:

1. Forwards to `render()` (fixes bug #1 for any other call site)
2. Lifts flat `{left, top, width, height}` options into
   `{position: {...}}` (fixes bug #2)

The shim refuses to install if anything in the prototype chain already
defines `_render`, so it auto-disables when upstream ships the real fix.

## Patch implementations

For methods where the diff shows the **complete** new method body, we
do a full prototype replacement:

- `setPosition` (bug #3) — full body shown in diff, replaced wholesale
- `clear` (bug #5) — full body shown in diff, replaced wholesale

For `activate` (bugs #1 and #2), the diff shows only the changed lines
inside the `if (this.enabled)` block. The early-return / state logic
above it is **not** visible. Replacing `activate` wholesale would mean
guessing that logic. Instead, we install a `_render` shim on HexHUD's
prototype that:

1. Catches the broken `this._render(true, options)` call from the
   unmodified `activate`
2. Lifts the flat `{left, top}` options into `{position: ...}`
3. Forwards to `this.render(...)`

This achieves the same observable behavior as the diff without touching
`activate` itself.

For `HexEditor` (bug #4), we mutate the static `DEFAULT_OPTIONS.tag`. If
that property is frozen, fall back to redefining the whole property via
`Object.defineProperty` with a merged copy.

## File layout

```
pf2e-km-v14-hex-hotfix/
├── CLAUDE.md         # this file
├── README.md         # user-facing install/uninstall/verify
├── module.json       # Foundry module manifest
└── scripts/
    └── main.js       # all the patch logic
```

No build step, no bundler, no dependencies. `scripts/main.js` is exactly
what Foundry loads.

## module.json placeholders for hosted-install path

For Forge installation, the manifest needs `manifest` and `download`
URLs pointing at the hosted artifact. The repo ships these as
`REPLACE_WITH_URL_TO_module.json` / `REPLACE_WITH_URL_TO_release.zip`
placeholders. The README walks through filling them in via GitHub
Releases.

## Verifying it works

After install + reload, F12 console should show:

```
pf2e-km-v14-hex-hotfix | init — installing ApplicationV2 _render safety net
pf2e-km-v14-hex-hotfix | installed _render safety net on ApplicationV2
pf2e-km-v14-hex-hotfix | pf2e-kingmaker 2.3.0 detected
pf2e-km-v14-hex-hotfix | eager import succeeded; named exports: HexHUD, HexEditor, ...
pf2e-km-v14-hex-hotfix | patched HexHUD prototype (setPosition, clear, _render)
pf2e-km-v14-hex-hotfix | patched HexEditor.DEFAULT_OPTIONS.tag = "form"
pf2e-km-v14-hex-hotfix | render hooks armed
```

If "eager import failed" appears instead, the layer-2 hook path is
active and the first-edit caveat applies.

In game: toggle Hex Controls, hover over hexes (no `TypeError` in
console), click a hex to edit, change a field, click Save (popup closes,
data persists).

## Known unknowns

- Whether `pf2e-km-compiled.mjs` exports `HexHUD` and `HexEditor` as
  named exports. We don't know. The eager-import code logs the export
  list — if a user reports back "first edit didn't save," that log line
  in their console will tell us whether the eager path failed and we
  fell back to layer 2.
- Whether `HexEditor.DEFAULT_OPTIONS` is frozen. The patch tries direct
  mutation first, falls back to property redefinition. Both should work
  but it's worth checking the console for the "could not mutate
  DEFAULT_OPTIONS directly" warning.
- The full body of `HexHUD#activate`. We sidestep by patching `_render`
  rather than replacing `activate`. If a future upstream change reorders
  the activate flow such that the `_render` call is removed entirely,
  this hotfix becomes a no-op (which is correct behavior — upstream
  fixed it, we should do nothing).

## When to retire this

Watch https://github.com/foundryvtt/foundryvtt-premium-content/issues/1617
for closure or a referenced PR. When pf2e-kingmaker 2.3.1+ ships:

1. Disable in Manage Modules
2. Uninstall (delete folder for self-hosted; Bazaar uninstall for Forge)
3. Delete this project

## Environment notes

- Target: Foundry VTT V14.360+ (matches pf2e-kingmaker 2.3.0's `minimum`)
- Maintainer host OS: CachyOS (Arch-based)
- Foundry data path on Linux: `~/.local/share/FoundryVTT/Data/`
- Modules go in: `~/.local/share/FoundryVTT/Data/modules/<module-id>/`
- Friend's Foundry: hosted on The Forge (Bazaar / "Install from
  Manifest" flow)

## Related modules / context

- **`pf2e-kingmaker`** (premium): the broken module this is patching
- **`pf2e-kingmaker-tools`** (BernhardPosselt, third-party): kingdom
  sheet automation. Has tile/drawing-based hex tracking that works
  independently of the official hex controls — usable as a fallback if
  this hotfix proves insufficient.
- **`pf2e` system**: V14-compatible, **not** the bug here.

## History

- **v0.1.0** (initial draft): Only addressed bug #1 via a global
  `_render` shim on multiple base prototypes. Missed bugs #2-5
  entirely. **Do not use** — the Save symptom requires bug #4
  specifically, which the v0.1 approach can't reach.
- **v0.2.0** (current): Addresses all 5 bugs via per-class prototype
  patching, with eager-import fast path and render-hook fallback.

## If extending the patch

1. Use the helper functions (`patchHexHUD`, `patchHexEditor`) — they're
   idempotent (WeakSet-tracked) and safe to call multiple times.
2. If a future bug surfaces in another KM class, add a new
   `patchXxx(klass)` and a corresponding render-hook handler in
   `onAnyRender`.
3. Don't pull in libWrapper or any other dependency. This module is
   meant to be deleted in a few days; keep it self-contained.
4. The console trail is the primary debugging tool because we can't
   read the upstream source. Log every install and every patched-method
   invocation if needed.
