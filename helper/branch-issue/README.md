# herdr-linear

`herdr-linear` is the bridge between the Issues panel and Linear's API: it answers in JSON.

- `main.go`: the program. `main_test.go`: its tests.
- The key comes only from the environment variable `LINEAR_API_KEY`. Never write it to a file or a log.
- The panel is [mods/branch-issue](../../mods/branch-issue/README.md). A change in the JSON needs a change there too.

```sh
go vet ./... && go test ./...
H="${HERDR_APP_HOME:-$HOME/.config/herdr-app}"
go build -o "$H/mods/branch-issue/bin/herdr-linear" .
```
