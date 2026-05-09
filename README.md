# pf2e-km-v14-hex-hotfix

Temporary hotfix module for the broken hex controls in **pf2e-kingmaker 2.3.0**
on **Foundry VTT V14**.

Tracks upstream issue: https://github.com/foundryvtt/foundryvtt-premium-content/issues/1617

## What it does

Installs a defensive `_render` shim on the base classes that pf2e-kingmaker's
hex controls layer most likely inherits from (`ApplicationV2`,
`DocumentSheetV2`, `InteractionLayer`, `CanvasLayer`). The shim forwards to
the V14 `render()` API. The shim only installs itself if neither the target
prototype nor any of its ancestors already defines `_render`, so it's safe
to leave running and won't interfere once upstream patches the bug for real.

## Install (Linux / CachyOS)

```bash
cp -r pf2e-km-v14-hex-hotfix ~/.local/share/FoundryVTT/Data/modules/
```

Then in Foundry:

1. Restart the world (or reload the page).
2. Go to **Manage Modules** in your world settings.
3. Enable **PF2e Kingmaker V14 Hex Controls Hotfix**.
4. Save module settings.

## Verify it loaded

Open the browser console (F12) on the Foundry page. You should see lines like:

```
pf2e-km-v14-hex-hotfix | init — installing base-class _render shims
pf2e-km-v14-hex-hotfix | installed _render shim on ApplicationV2
pf2e-km-v14-hex-hotfix | pf2e-kingmaker 2.3.0 detected; hotfix active
```

When you toggle Hex Controls and hover or save, you should see:

```
pf2e-km-v14-hex-hotfix | _render shim invoked on instance of <ClassName>
```

…instead of the `TypeError: this._render is not a function` spam.

## Uninstall

Once pf2e-kingmaker 2.3.1+ ships with the proper fix, disable this module
in **Manage Modules** and then:

```bash
rm -rf ~/.local/share/FoundryVTT/Data/modules/pf2e-km-v14-hex-hotfix
```

## Notes

- Module is "protected" upstream (shipped compiled), so this patch is
  inference-based from the stack trace in issue #1617. If your symptoms
  don't match the issue exactly, the shim may not catch your call site;
  share any new console errors and the shim list can be expanded.
- Version: 0.1.0
