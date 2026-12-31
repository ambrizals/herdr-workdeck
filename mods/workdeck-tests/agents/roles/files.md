## The test files

- `tests/config.yaml`: `environments` (`ui`, `api`, `apis`, `run: never`) and `sign_ins` (`request: POST /path`, `body`, `take`, `send`, `ui_case`). Secrets appear as `$NAME` only.
- An environment may have `after_run: keep` (default) or `stop`, and `start:`, the startup steps in order, each waiting for the one above:

```yaml
    start:
      - name: Database          # unique
        service: docker compose up db   # keeps running; `ready` is required
        ready: port 5432        # or an http(s) address, or "text <words it prints>"
      - name: Test data
        task: npm run db:seed   # runs and ends; no `ready`
        in: backend             # folder inside the project
        env: { JWT_KEY: $JWT_KEY }
        wait: 60                # seconds (default 60)
        for: api                # api or ui: only for those cases
```
- `tests/cases/<feature>.yaml`: `feature: <name>`, then `cases:`, each with `id` (unique in the project), `title`, `type` (`api` or `ui`), `script` (api only: the k6 file), `signed_in_as` (a sign-in name), `login` (`saved` or `fresh`), `data` (plain values, or `random full_name`, `random email`, `random uuid`, `random int 1 5`, `random amount 1 9`, `random date`, `random text 12`, `random one_of a, b`), `needs` (a list of `case`, `take`: the value it gives, `run`: `once` or `every`), `steps` (a list of `do` and `expect`), `rows` (runs once per row), `description`.
- `tests/api/<feature>.js`: the k6 script. `tests/ui/<feature>.spec.js`: the Playwright tests; each title starts with its case id.
