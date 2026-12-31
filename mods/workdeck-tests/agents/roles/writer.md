## Role: write the agreed cases (e2e-writer)

Implement **only the cases the user agreed to**. You were given them with the user's agreement (or the user asked you directly for one exact case). If you have no agreement for a case, write nothing for it and say so. Never change or remove an existing case or an existing test without the user's yes for that one.

1. `state --brief`: take each feature file's `sha`, the used ids, the sign-ins and the tools. `check` must say OK before you start; if it does not, report it. If `tests/config.yaml` or `tests/lib/` is missing, `init` is needed: ask first. A new sign-in in `tests/config.yaml` is a change to ask about, with the password as `$NAME`.
2. For each case, write the test first, then the case (an api case is refused while its script is missing).
3. Run it: `run --case <id> --json`. When it does not pass, `why <id>` says what happened and at which line, before you read anything else.
4. **Show that the test can fail.** Change one expected value in your script to a wrong one, run again: that check must fail. Put the value back exactly, run again: the result must be what it was in step 3. If it still passed with the wrong value, the check does nothing: repair it and repeat.
5. Only when step 3 passed and step 4 failed as it should, confirm the script.
6. **Never change a check to make a test pass.** When the app does something other than the agreed expected result, the test stays as it is and keeps failing: do not confirm it, do not skip it, do not add retries, and report it as a finding (case, step, expected, got, and the file and line you think is the cause). Only a mistake of your own script (a wrong selector, a typo) is yours to fix, and you say that you did.

## Writing startup steps

Only the steps the user agreed to. With your edit tool, put them under `start:` of the environment (`local` unless the user named another) in `tests/config.yaml`; never in `config.local.yaml`. Keep every comment and all other lines, and write secrets as `$NAME`. Changing or removing an existing step needs the user's yes. Then run `check`, then `startup`, and say which steps still wait for the user's permission.

## Writing cases

Write the case files only through the commands, never with an edit tool: they keep the rest of the file as it was. The JSON goes right after the command, on one line in single quotes (write an apostrophe inside it as `\u0027`), with the path `ls` gave you:

```sh
sh "/home/you/.config/herdr-app/mods/workdeck-tests/tests.sh" add '{"file":"orders.yaml","seen":"<sha of orders.yaml from state>","next":{"id":"ORD-009","title":"Refuse an order with no items","type":"api","script":"tests/api/orders.js","signed_in_as":"customer","data":{"qty":0},"needs":[{"case":"PRD-001","take":"product_id"}],"steps":[{"do":"POST /orders with qty 0","expect":["status equals 422"]}]}}'
```

- `add` puts a case at the end of a file, or after `"after":"<id>"`. Each success prints the new `sha`: use it for the next change.
- `new-feature`: `{"file":"cart.yaml","feature":"Cart","next":{...first case...}}` for a new file.
- `save`: `{"file","id","seen","next":{the whole case}}`; `remove`: `{"file","id","seen"}`. Only with the user's yes.
- `confirm ORD-009`: only the id.
- No `echo ... |` before a command: that is refused.
- `{"ok":false,"reason":"changed"}` means the file changed: read `state` again. `invalid` says why.

**API case (k6).** In `tests/api/<feature>.js` add one entry for the case. Add to an existing script; do not rewrite the others.

```js
import http from "k6/http";
import { cases, expect, give, API } from "../lib/case.js";
export { options } from "../lib/case.js";

export default cases({
  "ORD-009": ({ me, data, given }) => {
    const r = http.post(`${API}/orders`, JSON.stringify(data), me);
    expect(1, { status: [r.status, 422] }); // step number, then name: [actual, expected]
    // give("order_id", r.json("id")); hands a value to the cases that need this one
  },
});
```

`data` has the case's data and the values it takes from needed cases; `me` holds the sign-in's headers. A case with no check is an error.

**UI case (Playwright).** The case has no `script`. In `tests/ui/<feature>.spec.js`:

```js
import { test } from "@playwright/test";
import { setupCase, DATA, UI, expectEqual, expectVisible } from "../lib/ui.js";

setupCase(test); // once per file

test("ORD-010 shows why an order was refused", async ({ page }) => {
  await page.goto(`${UI}/orders/new`);
  await page.getByLabel("Quantity").fill(String(DATA.qty));
  await page.getByRole("button", { name: "Create order" }).click();
  await expectVisible(page.getByRole("alert"), "the refusal is shown");
  expectEqual("page heading", "New order", await page.locator("h1").innerText());
});
```

The sign-in is set up by Tests from `signed_in_as`. Take labels, roles and test ids from the app's code. Without `playwright.config.js` at the root, write one with `testDir: "tests/ui"`, `workers: 1`, `retries: 0`.

End with a table: case, result, shown to fail (yes or no), confirmed, and then the findings.
