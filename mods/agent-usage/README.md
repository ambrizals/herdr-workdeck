# Agent Usage

`agent-usage`: how much of your agents' limits is used, what uses it, and whether it will last. A dialog (`cmd-shift-u`).

## Good to know

- `collect.mjs` reads the agents' local records. The other files draw or calculate.

## Files

| File | What it does |
|---|---|
| `main.js` | Usage: will the agents' limits last, and what is eating them |
| `alias.js` | Plausible fake names for "hide names" (shared `names.hidden`): what a screenshot shows in place of a space, folder, tab, branch, machine or folder path |
| `claude-statusline.mjs` | Optional Claude Code statusLine command |
| `collect.mjs` | Claude Code, Codex, Copilot, OpenCode, Mistral Vibe, Antigravity CLI and local subscription readings on this machine, as one JSON document |
| `compact.js` | A compact view of the widget's current quota inputs |
| `controls.js` | The controls of docs/agents/design.md ("Controls"), one builder for each: its sizes, its colors and its states |
| `forecast-schedule.js` | Local minutes since midnight, Monday first |
| `glance.js` | The glance of the limits: the sidebar widget (props `{ role: "side" }`) |
| `limits.js` | A limit reading as words and as a block: the dialog's verdict and limits column, and the sidebar widget say it this way |
| `local-run.js` | Runs `collect.mjs` on this computer, also when an app started from the Dock doesn't find Node.js, and in WSL |
| `node.sh` | Runs node wherever it is installed |
| `model-rules.js` | the person's say on other models (issue #38): the models that aren't Anthropic's through Claude Code or OpenAI's through Codex (Ollama, LM Studio, DeepSeek, GLM, a gateway's), counted apart … |
| `pace.js` | The default schedule preserves the original weekly forecast |
| `pi-quotas.js` | Optional Pi extension |
| `reduce.js` | What the dashboard shows, worked out from the collectors' documents |
| `remote-run.js` | Every remote host runs collect.mjs from .cache/herdr-agent-usage/collect-<hash>-<bytes>.mjs in its home |
| `settings-collection.js` | The settings for how usage is collected |
| `settings-forecast.js` | One local schedule for all subscriptions |
| `settings-models.js` | The model list, rules and prices are independent of the dashboard's lifetime |
| `settings-subscriptions.js` | The settings for subscriptions |
| `settings-ui.js` | The same controls for all tabs of Agent Usage: controls.js in the sizes of a large window, and rows, headings and captions with the values of Power Tools Settings' ui.js |
| `settings.js` | Embedded in Power Tools Settings |
| `sh.js` | `sh` on every computer: `exec("sh", args, options)` that also works on Windows |
| `subscriptions.js` | A subscription can be reported by several apps |
| `usage-agents.js` | Registry for the Agent Usage dashboard, widget and settings |
| `usage-icon.js` | The icon of the usage widget |
| `usage-mode.js` | Both settings hosts must invalidate in-flight work, even if the user switches back before the underlying dialog renders again |

This mod has no tests here.

## Where it comes from

A copy from herdr-powertools. Changed: finds Node.js when Herdr is started from the Dock. Credits and licence: [NOTICE](../../NOTICE).
