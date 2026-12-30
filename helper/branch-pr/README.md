# herdr-pr

`herdr-pr` is the bridge between the PRs panel and GitHub: it runs `gh` and answers in JSON.

- `main.go`: the program. `main_test.go`: its tests.
- It uses the sign-in of `gh`, and holds no key of its own. Writing (merge, close, comment, review) happens only when the panel asks after a click.
- The panel is [mods/branch-pr](../../mods/branch-pr/README.md). A change in the JSON needs a change there too.

```sh
go vet ./... && go test ./...
H="${HERDR_APP_HOME:-$HOME/.config/herdr-app}"
go build -o "$H/mods/branch-pr/bin/herdr-pr" .
```
