import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { performance } from "node:perf_hooks";

// Finds a migration that writes rows (INSERT, UPDATE, DELETE, MERGE) into a
// table no earlier migration creates. On a new App database that statement
// fails with 42P01 (relation does not exist) and the preview deploy stops
// before the build; the usual cause is replacing the demo table in
// 0001_init.sql and keeping 0002_seed.sql. `pnpm validate:push` runs this
// after the type check.
//
// Files are read in the order the platform applies them (file name,
// localeCompare). A table counts as created by CREATE TABLE / VIEW /
// MATERIALIZED VIEW / FOREIGN TABLE, ALTER ... RENAME TO, or SELECT ... INTO,
// including inside dollar-quoted bodies. Tables the App definition maps
// (generated/app-registration.json) and no migration creates are assumed to
// exist already: a Database App upgraded in place keeps its tables outside
// db/migrations. The demo table is the exception, since only the demo
// 0001_init.sql ever creates it. Writes inside function bodies, DO blocks and
// WITH queries are not checked.

const DEMO_TABLE = "app_opportunities";

/** Lex PostgreSQL text into words, quoted identifiers, dollar bodies and punctuation. */
function tokenize(sql) {
  const tokens = [];
  let index = 0;
  while (index < sql.length) {
    const char = sql[index];
    const next = sql[index + 1];
    if (/\s/.test(char)) {
      index += 1;
    } else if (char === "-" && next === "-") {
      const end = sql.indexOf("\n", index);
      index = end === -1 ? sql.length : end + 1;
    } else if (char === "/" && next === "*") {
      let depth = 1;
      index += 2;
      while (index < sql.length && depth > 0) {
        if (sql.startsWith("/*", index)) {
          depth += 1;
          index += 2;
        } else if (sql.startsWith("*/", index)) {
          depth -= 1;
          index += 2;
        } else {
          index += 1;
        }
      }
    } else if (char === "'") {
      // E'...' strings accept backslash escapes; standard strings do not.
      const previous = tokens.at(-1);
      const escapes =
        previous?.type === "word" &&
        previous.end === index &&
        previous.value.toUpperCase() === "E";
      let cursor = index + 1;
      while (cursor < sql.length) {
        if (escapes && sql[cursor] === "\\") {
          cursor += 2;
        } else if (sql[cursor] === "'" && sql[cursor + 1] === "'") {
          cursor += 2;
        } else if (sql[cursor] === "'") {
          cursor += 1;
          break;
        } else {
          cursor += 1;
        }
      }
      tokens.push({ type: "string", value: sql.slice(index, cursor), start: index, end: cursor });
      index = cursor;
    } else if (char === '"') {
      let cursor = index + 1;
      let value = "";
      while (cursor < sql.length) {
        if (sql[cursor] === '"' && sql[cursor + 1] === '"') {
          value += '"';
          cursor += 2;
        } else if (sql[cursor] === '"') {
          cursor += 1;
          break;
        } else {
          value += sql[cursor];
          cursor += 1;
        }
      }
      tokens.push({ type: "quoted", value, start: index, end: cursor });
      index = cursor;
    } else if (char === "$" && /^\$(?:[A-Za-z_\u0080-￿][\w\u0080-￿]*)?\$/.test(sql.slice(index))) {
      const tag = /^\$(?:[A-Za-z_\u0080-￿][\w\u0080-￿]*)?\$/.exec(sql.slice(index))[0];
      const close = sql.indexOf(tag, index + tag.length);
      const end = close === -1 ? sql.length : close + tag.length;
      const body = sql.slice(index + tag.length, close === -1 ? sql.length : close);
      tokens.push({ type: "dollar", value: body, start: index, end });
      index = end;
    } else if (/[A-Za-z_\u0080-￿]/.test(char)) {
      const word = /^[A-Za-z_\u0080-￿][\w$\u0080-￿]*/.exec(sql.slice(index))[0];
      tokens.push({ type: "word", value: word, start: index, end: index + word.length });
      index += word.length;
    } else {
      tokens.push({ type: "punct", value: char, start: index, end: index + 1 });
      index += 1;
    }
  }
  return tokens;
}

function splitStatements(tokens) {
  const statements = [[]];
  for (const token of tokens) {
    if (token.type === "punct" && token.value === ";") statements.push([]);
    else statements.at(-1).push(token);
  }
  return statements.filter((statement) => statement.length > 0);
}

function isWord(token, ...values) {
  return token?.type === "word" && values.includes(token.value.toUpperCase());
}

/** Table key of an identifier: unquoted names fold to lower case, PostgreSQL-style. */
function identifierKey(token) {
  if (token?.type === "quoted") return token.value;
  if (token?.type === "word") return token.value.toLowerCase();
  return null;
}

/**
 * Read `[schema.]name` at `index`. The key is the last part only: a schema
 * prefix or search_path never makes a created table unknown here.
 */
function readTableName(tokens, index) {
  let key = identifierKey(tokens[index]);
  if (key === null) return null;
  let cursor = index + 1;
  while (tokens[cursor]?.type === "punct" && tokens[cursor].value === ".") {
    const part = identifierKey(tokens[cursor + 1]);
    if (part === null) break;
    key = part;
    cursor += 2;
  }
  return { key, token: tokens[index] };
}

function skipWords(tokens, index, ...values) {
  let cursor = index;
  while (isWord(tokens[cursor], ...values)) cursor += 1;
  return cursor;
}

function skipIfExists(tokens, index) {
  if (isWord(tokens[index], "IF") && isWord(tokens[index + 1], "NOT") && isWord(tokens[index + 2], "EXISTS")) {
    return index + 3;
  }
  if (isWord(tokens[index], "IF") && isWord(tokens[index + 1], "EXISTS")) return index + 2;
  return index;
}

/** The table a `CREATE ... TABLE|VIEW` starting at `index` creates, if it is one. */
function createdTableAt(tokens, index) {
  let cursor = skipWords(
    tokens,
    index + 1,
    "OR",
    "REPLACE",
    "GLOBAL",
    "LOCAL",
    "TEMP",
    "TEMPORARY",
    "UNLOGGED",
    "FOREIGN",
    "RECURSIVE",
    "MATERIALIZED",
  );
  if (!isWord(tokens[cursor], "TABLE", "VIEW")) return null;
  cursor = skipIfExists(tokens, cursor + 1);
  return readTableName(tokens, cursor)?.key ?? null;
}

/** Every table a run of tokens creates or renames into, wherever it appears. */
function tablesCreatedAnywhere(tokens) {
  const created = [];
  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index];
    if (isWord(token, "CREATE")) {
      const key = createdTableAt(tokens, index);
      if (key !== null) created.push(key);
    } else if (isWord(token, "RENAME") && isWord(tokens[index + 1], "TO")) {
      const key = readTableName(tokens, index + 2)?.key;
      if (key) created.push(key);
    } else if (token.type === "dollar") {
      created.push(...tablesCreatedAnywhere(tokenize(token.value)));
    }
  }
  return created;
}

/** The table a top-level statement writes rows into, if it is a plain write. */
function writtenTable(statement) {
  const [first] = statement;
  let cursor;
  if (isWord(first, "INSERT", "MERGE") && isWord(statement[1], "INTO")) cursor = 2;
  else if (isWord(first, "DELETE") && isWord(statement[1], "FROM")) cursor = 2;
  else if (isWord(first, "UPDATE")) cursor = 1;
  else return null;
  cursor = skipWords(statement, cursor, "ONLY");
  const name = readTableName(statement, cursor);
  if (!name) return null;
  const verb = first.value.toUpperCase();
  return { ...name, verb: verb === "UPDATE" ? verb : `${verb} ${statement[1].value.toUpperCase()}` };
}

/** Tables a top-level `SELECT ... INTO [TEMP] [TABLE] name` creates. */
function selectIntoTable(statement) {
  if (!isWord(statement[0], "SELECT")) return null;
  let depth = 0;
  for (let index = 1; index < statement.length; index += 1) {
    const token = statement[index];
    if (token.type === "punct" && token.value === "(") depth += 1;
    else if (token.type === "punct" && token.value === ")") depth -= 1;
    else if (depth === 0 && isWord(token, "INTO")) {
      const cursor = skipWords(statement, index + 1, "TEMP", "TEMPORARY", "UNLOGGED", "TABLE");
      return readTableName(statement, cursor)?.key ?? null;
    }
  }
  return null;
}

function lineOf(sql, offset) {
  let line = 1;
  for (let index = 0; index < offset; index += 1) if (sql[index] === "\n") line += 1;
  return line;
}

/**
 * Writes into a table no earlier statement creates, for migrations in apply
 * order. `mappedTables` are the tables the App definition maps.
 */
function findMigrationTableProblems(migrations, mappedTables = []) {
  const events = [];
  for (const migration of migrations) {
    for (const statement of splitStatements(tokenize(migration.sql))) {
      const write = writtenTable(statement);
      if (write) {
        events.push({
          kind: "write",
          file: migration.name,
          line: lineOf(migration.sql, write.token.start),
          table: write.key,
          verb: write.verb,
        });
      }
      const selected = selectIntoTable(statement);
      if (selected !== null) events.push({ kind: "create", file: migration.name, table: selected });
      for (const table of tablesCreatedAnywhere(statement)) {
        events.push({ kind: "create", file: migration.name, table });
      }
    }
  }

  const createdInBatch = new Map();
  for (const event of events) {
    if (event.kind === "create" && !createdInBatch.has(event.table)) {
      createdInBatch.set(event.table, event.file);
    }
  }
  const mapped = new Set();
  for (const table of mappedTables) {
    const last = String(table).split(".").at(-1);
    if (last.toLowerCase() === DEMO_TABLE) continue;
    mapped.add(last);
    mapped.add(last.toLowerCase());
  }

  const known = new Set();
  const problems = [];
  const reported = new Set();
  for (const event of events) {
    if (event.kind === "create") {
      known.add(event.table);
      continue;
    }
    if (known.has(event.table)) continue;
    const createdLaterIn = createdInBatch.get(event.table) ?? null;
    if (createdLaterIn === null && mapped.has(event.table)) continue;
    const id = `${event.file}\0${event.table}`;
    if (reported.has(id)) continue;
    reported.add(id);
    problems.push({
      file: event.file,
      line: event.line,
      table: event.table,
      verb: event.verb,
      createdLaterIn,
    });
  }
  return problems;
}

/** Migration files as the platform collects them: flat `*.sql` files, sorted by name. */
function readMigrations(appRoot) {
  const dir = join(appRoot, "db/migrations");
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith(".sql"))
    .map((entry) => ({ name: entry.name, sql: readFileSync(join(dir, entry.name), "utf8") }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** Tables the generated App registration maps; none when it has not been generated. */
function readMappedTables(appRoot) {
  try {
    const registration = JSON.parse(
      readFileSync(join(appRoot, "generated/app-registration.json"), "utf8"),
    );
    return (registration.data_model?.entities ?? [])
      .map((entity) => entity?.table)
      .filter((table) => typeof table === "string" && table.length > 0);
  } catch {
    return [];
  }
}

function formatMigrationTableProblems(problems) {
  const lines = [
    `db/migrations check failed: ${problems.length === 1 ? "a migration writes" : "migrations write"} rows into a table that no earlier migration creates. On a new App database the preview deploy stops there with: relation does not exist (42P01).`,
  ];
  for (const problem of problems) {
    lines.push(
      problem.createdLaterIn
        ? `- db/migrations/${problem.file} line ${problem.line}: ${problem.verb} ${problem.table}, but table "${problem.table}" is created later, in ${problem.createdLaterIn}. Migrations run in file-name order.`
        : `- db/migrations/${problem.file} line ${problem.line}: ${problem.verb} ${problem.table}, but no migration creates table "${problem.table}".`,
    );
  }
  if (problems.some((problem) => problem.table === DEMO_TABLE)) {
    lines.push(
      `0001_init.sql and 0002_seed.sql are the template's demo pair: 0002_seed.sql only fills ${DEMO_TABLE}. When you replace or delete the demo table, replace or delete 0002_seed.sql with it.`,
    );
  }
  lines.push(
    "Otherwise create the table before the write: in the same file, or in a migration whose name sorts earlier.",
    "Never edit a migration that has already been applied (the deploy checks its checksum). If the flagged file is applied and the table already exists in this App's database, delete the file or add CREATE TABLE IF NOT EXISTS in a new migration that sorts before it.",
  );
  return lines.join("\n");
}

const startedAt = performance.now();
const root = process.cwd();
const problems = findMigrationTableProblems(readMigrations(root), readMappedTables(root));
console.log(
  JSON.stringify({
    event: "app_validation.stage",
    stage: "migrations",
    durationMs: Math.round(performance.now() - startedAt),
    outcome: problems.length === 0 ? "success" : "error",
  }),
);
if (problems.length > 0) {
  console.error(formatMigrationTableProblems(problems));
  process.exitCode = 1;
}
