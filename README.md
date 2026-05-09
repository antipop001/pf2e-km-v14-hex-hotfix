# pf2e-km-v14-hex-hotfix

Temporary hotfix module for the broken hex controls in **pf2e-kingmaker 2.3.0**
on **Foundry VTT V14**.

Mirrors the upstream patch from
https://github.com/foundryvtt/foundryvtt-premium-content/issues/1617 at
runtime, so it works on hosted services (The Forge) where you can't edit
module files directly.

## What it fixes

Five things, all from the upstream diff in issue #1617:

1. `HexHUD#activate()` calling V13's removed `_render()` method.
2. `HexHUD#activate()` passing flat `{left, top}` options instead of V14's
   `{position: {left, top}}` shape.
3. `HexHUD#setPosition()` using jQuery `.css()` on a raw HTMLElement.
4. `HexEditor.DEFAULT_OPTIONS` missing `tag: "form"` — **this is what
   breaks Save**.
5. `HexHUD#clear()` using jQuery `.hide()` and skipping `close()`.

## Installing on a self-hosted Foundry (Linux / CachyOS)

```bash
unzip pf2e-km-v14-hex-hotfix.zip -d ~/.local/share/FoundryVTT/Data/modules/
```

Then in Foundry: enable **PF2e Kingmaker V14 Hex Controls Hotfix** in
Manage Modules and reload.

## Installing on The Forge (or any hosted Foundry)

Forge doesn't allow direct file edits to installed modules, but it does
let you install custom modules via a manifest URL. You need to host the
module somewhere reachable, then have your friend point Forge at the
manifest.

### Step 1 — host the module

Easiest path: GitHub Releases.

1. Create a new public GitHub repo (e.g. `pf2e-km-v14-hex-hotfix`).
2. Upload the contents of this folder to the repo.
3. Create a release (tag `v0.2.0`).
4. Attach `pf2e-km-v14-hex-hotfix.zip` as a release asset.
5. Note the two URLs you'll need:
   - **Manifest URL** — raw URL to `module.json`, e.g.
     `https://github.com/<you>/pf2e-km-v14-hex-hotfix/releases/download/v0.2.0/module.json`
   - **Download URL** — release asset URL for the zip, e.g.
     `https://github.com/<you>/pf2e-km-v14-hex-hotfix/releases/download/v0.2.0/pf2e-km-v14-hex-hotfix.zip`

### Step 2 — fix the manifest

Open `module.json` and replace the two placeholder URLs:

```json
"manifest": "REPLACE_WITH_URL_TO_module.json",
"download": "REPLACE_WITH_URL_TO_release.zip",
```

with the real URLs from step 1. Re-zip and re-upload to the release if
you've already cut it. (Yes, this means the manifest references its own
URL — that's how Foundry checks for updates, and it's expected.)

### Step 3 — friend installs on Forge

1. In Forge, go to the **Bazaar** tab.
2. Open the **Toolbox** in the sidebar.
3. Click **Install from Manifest**.
4. Paste the manifest URL.
5. Click Install.

Then in their world: enable **PF2e Kingmaker V14 Hex Controls Hotfix** in
Manage Modules and reload.

## Verifying it loaded

Open the browser console (F12) on the Foundry page. Expected log lines:

```
pf2e-km-v14-hex-hotfix | init — installing ApplicationV2 _render safety net
pf2e-km-v14-hex-hotfix | installed _render safety net on ApplicationV2
pf2e-km-v14-hex-hotfix | pf2e-kingmaker 2.3.0 detected
pf2e-km-v14-hex-hotfix | eager import succeeded; named exports: ...
pf2e-km-v14-hex-hotfix | patched HexHUD prototype (setPosition, clear, _render)
pf2e-km-v14-hex-hotfix | patched HexEditor.DEFAULT_OPTIONS.tag = "form"
pf2e-km-v14-hex-hotfix | render hooks armed
```

If the eager import fails (compiled module doesn't expose those classes
as named exports), you'll see this instead:

```
pf2e-km-v14-hex-hotfix | eager import failed (...); falling back to render hooks
```

That's not a problem — the patches will apply the first time a HexHUD or
HexEditor instance renders, with one caveat (see below).

## Caveat: the "first edit" issue

If the eager import fails and we fall back to render hooks, the **very
first time** someone opens the hex editor in a session, their Save click
won't persist. That's because the hook fires after the editor element is
already created with the wrong tag. From the second edit onward, every
opened editor will work correctly.

If you see the "eager import succeeded" log line above, this caveat does
not apply — patches are in place before any instance is created.

## Uninstall

Once pf2e-kingmaker 2.3.1+ ships with the proper fix:

**Self-hosted:**

```bash
rm -rf ~/.local/share/FoundryVTT/Data/modules/pf2e-km-v14-hex-hotfix
```

**Forge:** disable in Manage Modules, then uninstall via the Bazaar.

## Notes

- The shim is designed to be inert once upstream is fixed (own properties
  on the class win over our prototype patches), so leaving it installed
  isn't dangerous, but there's no reason to keep dead code around.
- Version: 0.2.0
- Issue tracker: https://github.com/foundryvtt/foundryvtt-premium-content/issues/1617
