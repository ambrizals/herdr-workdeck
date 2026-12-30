# Kubernetes

`kube`: browse a cluster; logs, shell, YAML, scale, delete, restart, port forwarding and secrets.

## Good to know

- Runs `kubectl` against the cluster the person chose. Ask before everything that changes the cluster.
- A secret's value is read only after Reveal or Copy, and is never kept.

## Files

| File | What it does |
|---|---|
| `main.js` | Kubernetes: an OpenLens-style cluster view for Herdr |
| `bulk.js` | Added for this setup: what Scale and Delete do for the ticked rows |
| `demo.js` | Demo clusters: made-up kubectl answers for contexts named "demo:…", so the panel can be shown (screenshots, trying it out, development) without a cluster |
| `forwards.js` | Added for this setup: port forwards that are remembered |
| `kube.js` | Kubernetes data for the kube mod: kubectl calls, the resource kinds OpenLens shows, their table columns, and small formatters |
| `logs.js` | Log lines for the kube log viewer: the kubectl arguments, parsing, levels, merging and filtering |
| `logview.js` | The log viewer: a kube pane opened with props { logs: spec }. Reads `kubectl logs` for a pod or every pod of a workload, follows by re-reading from the newest timestamp every 2 s, and lets … |
| `ports.js` | Added for this setup: what a port forward is, without running or drawing anything |
| `secret.js` | Reading one value of a secret, when asked for |
| `setup.js` | Shown when the program this panel needs isn't ready: what is missing, the command, and the way to the setup check (mods/workdeck-setup-check), which runs it |
| `topbar.js` | Added for this setup: the top bar (workdeck-topbar) draws this panel's title, search and refresh |

Tests: `node --test mods/kube/*.test.*js` from the top of the repository.

## Where it comes from

A copy from jchen0824's herdr-mods. Changed: revealing secrets, selecting several, port forwarding, top bar. Credits and licence: [NOTICE](../../NOTICE).
