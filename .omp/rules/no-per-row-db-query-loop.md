---
name: no-per-row-db-query-loop
description: "Never await one DB query per row in a JS loop against a remote Postgres — batch into one statement"
condition: ["for \\(const [^)\\n]* of [^)\\n]*\\) \\{[\\s\\S]{0,600}?\\.query\\(", "for \\(let \\w+ = 0;[^\\n]*\\n[\\s\\S]{0,600}?\\.query\\("]
scope: ["tool:write(*.mjs)", "tool:edit(*.mjs)"]
---

One remote round trip here costs ~1–3s. A `for` loop that `await`s `client.query(...)` per row turns an N-row seed or cleanup into N × latency (24 duplicate merges = 20s of pure waiting).

Batch instead:
- Inserts: one `insert ... select ... from json_to_recordset($1::json)` / `unnest($1::text[], $2::numeric[])` statement, or `on conflict do nothing` on a unique key so re-runs are idempotent without lookup queries.
- Updates/deletes keyed by a JS list: one `update ... from (values (...),(...)) v(...)` or `delete ... using (<cte>)` — not a loop of single-row statements.
- Resolve ids up front in ONE `select ... json_object_agg(...)` and keep the map in memory.
- `begin`/`commit` on a single client does NOT reduce round trips; only fewer statements do.

If a per-row statement is truly unavoidable, say why and show the row count so the cost is explicit.