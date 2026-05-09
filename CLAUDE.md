# CLAUDE.md

Context file for working on this module in Claude Code.

## What this is

`pf2e-km-v14-hex-hotfix` — a tiny, disposable Foundry VTT module that
monkey-patches the broken hex controls in **pf2e-kingmaker 2.3.0** on
**Foundry V14**. Intended lifespan: until upstream ships 2.3.1+ with the
real fix, then delete.

This is **not** a fork of pf2e-kingmaker. The upstream module is shipped
compiled and `"protected": true`, so we cannot edit its source. We
side-load a separate module that installs a defensive shim on the base
classes the broken code most likely inherits from.

## Upstream bug

- **Issue:** https://github.com/foundryvtt/foundryvtt-premium-content/issues/1617
- **Filed by:** BernhardPosselt (also maintains the `pf2e-kingmaker-tools`
  third-party module — he's reliable, fix should turn around quickly)
- **Filed:** May 5, 2026
- **Status when this hotfix was written:** Open, unassigned, no PR

### Repro

1. Toggle Hex Controls on the Stolen Lands map
2. Edit a hex
3. Click Save
4. Popup does not close, data does not persist

### Stack trace

```
Uncaught (in promise) TypeError: this._render is not a function
    activate          pf2e-km-compiled.mjs:1165
    #onMouseMove      pf2e-km-compiled.mjs:1893
    notifyListeners   EventBoundary.ts:1454
    notifyTarget      EventBoundary.ts:662
    propagate         EventBoundary.ts:299
    dispatchEvent     EventBoundary.ts:210
    mapPointerMove    EventBoundary.ts:827
    mapEvent          EventBoundary.ts:231
    onPointerMove     EventSystem.ts:396
```

The error fires on hover (the `#onMouseMove` path) AND on Save. Same `this`,
same missing method — the entire hex controls layer is calling a method
that no longer exists.

## Root cause

Foundry V13's `Application` base class had a private `_render(force, options)`
method that subclasses commonly invoked. V14 replaced `Application` with
`ApplicationV2`, which exposes only the public `render(options)` API and
restructures the internals (`_renderHTML`, `_replaceHTML`, etc.).

pf2e-kingmaker 2.3.0 declares `"verified": "14"` in its manifest and was
substantially ported, but at least one call site in the hex controls layer
still calls the old `this._render(...)`. On V14 the call throws a
`TypeError` and the surrounding promise chain (mouse handler, save
submission) silently fails.

## How the hotfix works

`scripts/main.js` installs a `_render` shim on multiple candidate base
classes. The shim is conservative:

1. It refuses to install on a prototype that already defines `_render`,
   either as own property or anywhere up the prototype chain. This means
   when upstream patches the bug — almost certainly by adding `_render`
   to its own class or by renaming the call site — the shim becomes inert
   automatically (own property wins over inherited, and the install check
   prevents it from overwriting anything).
2. When invoked, it forwards to `this.render(...)`. For ApplicationV2
   subclasses, that's the correct V14 API and should produce the right
   behavior. For canvas layers, `render()` exists from PIXI and behaves
   reasonably enough to unblock the call chain.
3. It logs every install and every invocation, prefixed with the module
   id, so it's easy to verify in the console.

### Patch targets

| Target | Why |
|---|---|
| `foundry.applications.api.ApplicationV2.prototype` | Most likely base for the hex edit popup |
| `foundry.applications.api.DocumentSheetV2.prototype` | If the hex sheet extends a document sheet |
| `foundry.canvas.layers.InteractionLayer.prototype` | The canvas layer that handles `#onMouseMove` and `activate()` is almost certainly here |
| `foundry.canvas.layers.CanvasLayer.prototype` | Backstop above InteractionLayer |
| Any canvas layer whose constructor name matches `/king\|hex\|kingdom/i` | Catches custom subclasses that don't inherit `_render` from a patched base |

Layer scan runs on every `canvasReady` (cheap; uses a `WeakSet` to avoid
double-patching).

## File layout

```
pf2e-km-v14-hex-hotfix/
├── CLAUDE.md         # this file
├── README.md         # user-facing install/uninstall/verify
├── module.json       # Foundry module manifest
└── scripts/
    └── main.js       # all the patch logic
```

There is intentionally no build step, no bundler, no dependencies. The
file in `scripts/main.js` is exactly what Foundry loads.

## Verifying it works

After install + reload, F12 console should show:

```
pf2e-km-v14-hex-hotfix | init — installing base-class _render shims
pf2e-km-v14-hex-hotfix | installed _render shim on ApplicationV2
pf2e-km-v14-hex-hotfix | installed _render shim on InteractionLayer
pf2e-km-v14-hex-hotfix | pf2e-kingmaker 2.3.0 detected; hotfix active
```

Then with Hex Controls toggled on, hovering or saving on the Stolen Lands
map should produce:

```
pf2e-km-v14-hex-hotfix | _render shim invoked on instance of <ClassName>
```

…instead of the original `TypeError`. The class name in that log line is
useful diagnostic info — if it's something exotic that doesn't match the
patched bases, the patch list in `patchKnownBases()` may need to be
extended.

## Known unknowns

- We have not seen the kingmaker source. Class names, exact inheritance,
  and the full set of broken call sites are inferred from the stack trace.
- The Save path may have additional brokenness beyond the missing
  `_render` (e.g., form data extraction). The shim only fixes the missing
  method; if Save still fails to persist after the popup closes cleanly,
  that's a separate bug and would need a different patch.
- ApplicationV2's `render()` does not have exactly the same semantics as
  V13's `_render(force, options)`. If the kingmaker code passes
  positional `force` as first arg, our shim forwards it unchanged — which
  is fine for `render(options)` because objects-as-first-arg is the
  expected shape and a truthy boolean as first arg won't break (it'll be
  treated as an options object via duck typing).

## When to retire this

Watch https://github.com/foundryvtt/foundryvtt-premium-content/issues/1617
for closure or a referenced PR. When pf2e-kingmaker 2.3.1+ is released
and verified to fix the hex controls:

1. Disable this module in **Manage Modules**
2. `rm -rf ~/.local/share/FoundryVTT/Data/modules/pf2e-km-v14-hex-hotfix`
3. Delete this project folder

The shim is designed to be inert once upstream is fixed (own property
wins over inherited), so leaving it installed isn't dangerous, but
there's no reason to keep dead code around.

## Environment notes

- Target: Foundry VTT V14.360+ (matches pf2e-kingmaker 2.3.0's `minimum`)
- Host OS for the maintainer: CachyOS (Arch-based)
- Foundry data path on Linux: `~/.local/share/FoundryVTT/Data/`
- Modules go in: `~/.local/share/FoundryVTT/Data/modules/<module-id>/`

## Related modules / context

- **`pf2e-kingmaker`** (premium): the broken module this is patching
- **`pf2e-kingmaker-tools`** (BernhardPosselt, third-party): kingdom sheet
  automation, camping, weather. Has a tile/drawing-based mode for tracking
  claimed hexes / worksites that works independently of the official hex
  controls — usable as a fallback if this hotfix proves insufficient.
- **`pf2e` system**: V14-compatible via the `v14-dev` branch / current
  releases, **not** the bug here. Don't touch.

## If extending the patch

If you add new patch targets, keep these rules:

1. Use `installRenderShim(proto, label)` — never directly assign
   `proto._render`. The helper does the prototype-chain check that
   prevents overwriting a real `_render` upstream might add later.
2. Prefer patching base classes over instances. Foundry recreates canvas
   layer instances on scene change; prototypes are stable.
3. Log every install and every invocation. The console trail is the
   primary debugging tool because we can't read the upstream source.
4. Don't pull in libWrapper or any other dependency. This module is
   meant to be deleted in a few days; keep it self-contained.
