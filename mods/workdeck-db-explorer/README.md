# DB Explorer

`workdeck-db-explorer`: browse and edit SQLite, Postgres and MySQL: rows, tables, types, a diagram, import and export.

## Good to know

- Files without app imports, such as `logic.js`, `catalog.js`, `ddl.js` and `edit.js`, hold the rules and run under `node --test`. The `*-view.js` files draw.
- `guard.js` decides what may be written, and `env.js` which database is production. Every new way to write must go through them.
- SQL goes to programs as arguments and never through a shell. Long SQL goes in pieces, because Linux takes at most 128 kB in one argument.
- Title and buttons are in the top bar: `workdeck-topbar/db-bar.js`.
- The tests against real databases need two containers: see the `workdeck-test-release` skill.

## Files

| File | What it does |
|---|---|
| `main.js` | DB Explorer: browse and query the MySQL, MariaDB and Postgres databases in your Docker containers |
| `catalog.js` | Everything in a database, grouped by kind, and what is known about one object |
| `cluster.js` | Clustered layout: tables with only one neighbour sit right next to it |
| `connect.js` | How DB Explorer reaches a database: docker, psql on this computer, or Python for SQLite files |
| `csv-parts.js` | A CSV file read in parts |
| `ddl.js` | SQL that changes the shape of a database: columns, tables, types, views |
| `diagram-svg.js` | A diagram as one SVG document, for export |
| `diagram-view.js` | The Diagram tab: tables as boxes, foreign keys as orthogonal lines |
| `diagram.js` | Layout of an entity-relationship diagram, with no app imports, so `node --test` can run it |
| `edit.js` | Reading rows for the editor, and saving them |
| `env.js` | How careful to be with a database: local, staging or production, and the rules that follow |
| `grid.js` | The table grid: it scrolls itself on both axes, because a list that scrolls inside a sideways scroll area takes the sideways wheel for itself |
| `guard.js` | What may change a database, and when |
| `info-view.js` | The Info view: about a database (its names, how careful to be with it, its connection) or about a table |
| `lex.js` | Reads SQL as tokens, the way each database (and its client program) does, and says what a piece of SQL would do |
| `logic.js` | The rules of DB Explorer, with no app imports, so `node --test` can run them |
| `menus.js` | The menus on a connection, a database, a table and the other things in the list, and "+ New" |
| `moves.js` | Tables moved by hand: positions on top of a finished drawing |
| `object-view.js` | What opens for things that are not tables: the SQL of a view, a function or a trigger, and the values of an enum |
| `outcome.js` | What a failed change left behind, and how to say it |
| `pending.js` | The changes a person made to the rows of one table and has not saved |
| `row-panel.js` | The panel at the right of the grid with one row: each column in its own field |
| `rows-view.js` | The Data view: the rows of a table, and the changes a person makes to them before saving |
| `saved.js` | Saved connections: Postgres servers a person added by hand |
| `sidebar.js` | The list of databases and what is in them, at the left |
| `structure-view.js` | The Structure view: the columns, indexes and links of a table, and changing them |
| `testkit.mjs` | For the tests against real databases: runs SQL the way main.js does, in the containers herdr-test-pg and herdr-test-mysql and in temporary SQLite files |
| `transfer-view.js` | Rows to a file and back: CSV, JSON and SQL |
| `transfer.js` | Rows to text and back: CSV, JSON and INSERT |
| `tree.js` | The list at the left as flat rows of one height: projects, connections, databases, schemas, groups (Tables, Views, Types and so on) and the things in them |
| `ui.js` | The small pieces every DB Explorer screen draws with, so they all look the same |
| `untangle-cli.mjs` | Runs an untangle search outside the app, where it is faster and never blocks the window |
| `untangle.js` | Untangle: move the tables of a diagram until its lines cross as little as possible, with no app imports, so `node --test` can run it |
| `update.js` | New versions: a check against the GitHub tags once a day, and an update that installs a release |
| `version.js` | Versions and tags, without input or output, so the tests can run them |

Tests: `node --test mods/workdeck-db-explorer/*.test.*js` from the top of the repository.

## Where it comes from

A copy from herdr-db-explorer. Changed: editing, protection, list by type, diagram, top bar. Credits and licence: [NOTICE](../../NOTICE).
