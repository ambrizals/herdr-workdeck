---
name: workdeck-test-release
description: How to run Workdeck's unit, integration and Go tests, what the GitHub CI checks, and how to make a release. Use when testing a change, when CI fails, when writing a test, or when asked to release a version.
---

# Test and release Workdeck

## Tests

Node.js 22.13 or later and Python 3. Nothing to install.

```sh
node --test scripts/*.test.mjs mods/*/*.test.*js mods/*/agents/*.test.mjs    # everything
node --test mods/workdeck-spaces/*.test.*js         # one mod
for m in branch-pr branch-issue; do (cd helper/$m && go vet ./... && go test ./...); done
```

A few minutes for everything is normal. Tests use made-up data in a temporary folder, never the person's own files.

### Integration tests

DB Explorer's tests also run against real databases. Without them, 39 tests skip themselves: say so when you report. They look for two containers by name, and make and drop databases of their own inside:

```sh
docker run -d --name herdr-test-pg -e POSTGRES_USER=shop -e POSTGRES_PASSWORD=only-for-tests -e POSTGRES_DB=shop postgres:17
docker run -d --name herdr-test-mysql -e MYSQL_ROOT_PASSWORD=only-for-tests mysql:8.4
node --test mods/workdeck-db-explorer/*.test.*js
```

Ask before starting Docker or removing a container you didn't start.

## CI

`.github/workflows/tests.yml` runs on every push to `main`, `dev` and `ci/**`, and on pull requests:

- **Unit** on Linux, with Node 22.13 and 24.
- **Integration** on Linux with Postgres 17, MySQL 8.4 and SQLite. A skipped test counts as a failure here.
- **Go helpers**: vet, test and build.

The same unit tests run on macOS in their own workflow, `.github/workflows/tests-macos.yml`. It is optional: GitHub often has no Mac free, and then that workflow fails without a test having failed. A green **Tests** run therefore doesn't prove macOS: open the macOS run, or run the tests on a Mac before a release. CI has no Herdr, so `herdr-app check` and how things look must be checked on a computer with Herdr.

When only Linux fails, look for a program that is in another place, or an argument over 128 kB. Fix the cause; don't skip the test.

## Release

Only when the maintainer asks.

1. Everything is on `main`, and CI is green for that commit.
2. `herdr-app check` passes for each folder in `mods/`.
3. Look through the changes for private names, paths and keys. Pictures show sample data only.
4. Choose the number: fixes 1.0.1, new features 1.1.0, something that breaks an installed layout 2.0.0.
5. `gh release create vX.Y.Z --target <commit> --title "Workdeck X.Y.Z" --notes-file <file>`: what is new, how to install it, and what wasn't tested.

Don't move a tag that is already published unless the maintainer asks for exactly that.
