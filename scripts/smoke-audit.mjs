/**
 * NepARENA smoke + audit script (no dependencies).
 *
 * Usage:
 *   node scripts/smoke-audit.mjs [baseUrl]
 *   npm run smoke -- http://127.0.0.1:5173
 *
 * Checks:
 *  1. Key routes respond (HTTP < 400).
 *  2. No service-role/secret keys in client source (src/).
 *  3. No raw user-input interpolation inside PostgREST .or() strings.
 *  4. No hardcoded dark surfaces outside intentional scrims/media/games.
 *  5. Supabase migration probes (dashboard_id, form_waitlist, RPC) via REST
 *     when VITE_SUPABASE_URL + anon key are discoverable in src/lib/supabase.ts.
 *
 * Exits non-zero on route or invariant failures; migration probes are
 * reported as warnings (they track manual SQL application steps 60-64).
 */
import { readFileSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";

const BASE = (process.argv[2] || "http://127.0.0.1:5173").replace(/\/$/, "");
const root = process.cwd();
const failures = [];
const warnings = [];

function sourceFiles(dir) {
  const files = [];
  const stack = [dir];
  while (stack.length) {
    const cur = stack.pop();
    let entries;
    try {
      entries = readdirSync(cur, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const e of entries) {
      const p = join(cur, e.name);
      if (e.isDirectory()) {
        if (e.name !== "node_modules") stack.push(p);
      } else if (/\.(ts|tsx)$/.test(e.name)) {
        files.push(p);
      }
    }
  }
  return files;
}

const srcFiles = sourceFiles(resolve(root, "src")).filter(
  (f) => !f.includes(`${join("src", "components", "ui")}/`) && !f.endsWith("__root.tsx"),
);

// 1) Routes
const routes = [
  "/",
  "/dashboard",
  "/efootball-nepal/dashboard/00000000-0000-0000-0000-000000000000/overview",
  "/messages",
  "/my-registrations",
  "/auth",
];
for (const path of routes) {
  try {
    const res = await fetch(BASE + path, { redirect: "manual" });
    if (res.status >= 400) failures.push(`route ${path} -> HTTP ${res.status}`);
    else console.log(`ok   route ${path} (${res.status})`);
  } catch (e) {
    failures.push(`route ${path} unreachable: ${e.message}`);
  }
}

// 2) Secret keys in client source
const secretRe = /SERVICE_ROLE|sb_secret|service_role_key/i;
for (const f of srcFiles) {
  const text = readFileSync(f, "utf8");
  if (secretRe.test(text)) failures.push(`possible secret key in ${f.replace(root, "")}`);
}

// 3) Raw .or() interpolation with variables (safeOrFilter is the approved path)
const rawOrRe = /\.or\(\s*`[^`]*\$\{/;
for (const f of srcFiles) {
  const text = readFileSync(f, "utf8");
  if (rawOrRe.test(text)) failures.push(`raw .or() interpolation in ${f.replace(root, "")} — use safeOrFilter()`);
}

// 4) Hardcoded dark surfaces (excluding scrims bg-black/xx, games, ui primitives)
const darkRe = /bg-(zinc-900|neutral-900|slate-900|gray-900)\b|bg-\[#[0-9a-f]{6}\]|border-white\/\d|bg-white\/\[/i;
let darkHits = 0;
for (const f of srcFiles) {
  if (/Game/.test(f)) continue;
  const lines = readFileSync(f, "utf8").split("\n");
  lines.forEach((line, i) => {
    if (darkRe.test(line) && !line.includes("bg-black/")) {
      darkHits++;
      if (darkHits <= 10) warnings.push(`hardcoded colour ${f.replace(root, "")}:${i + 1}`);
    }
  });
}
if (darkHits > 10) failures.push(`${darkHits} hardcoded dark-surface hits (first 10 warned above)`);
else console.log(`ok   hardcoded dark surfaces: ${darkHits}`);

// 5) Migration probes via REST (best-effort)
try {
  const supabaseTs = readFileSync(resolve(root, "src/lib/supabase.ts"), "utf8");
  const urlMatch = supabaseTs.match(/https:\/\/[a-z0-9]+\.supabase\.co/);
  const keyMatch = supabaseTs.match(/sb_publishable_[A-Za-z0-9_-]+/);
  if (urlMatch && keyMatch) {
    const headers = { apikey: keyMatch[0] };
    const probes = [
      ["organizers?select=dashboard_id&limit=1", "62 dashboard_id"],
      ["form_waitlist?select=id&limit=1", "61 form_waitlist"],
      ["posts?select=tournament_id&limit=1", "63 posts.tournament_id"],
    ];
    for (const [path, label] of probes) {
      const res = await fetch(`${urlMatch[0]}/rest/v1/${path}`, { headers });
      const body = await res.text();
      if (res.ok) console.log(`ok   migration probe ${label}: applied`);
      else warnings.push(`migration probe ${label}: NOT applied yet (${body.slice(0, 120)})`);
    }
    const rpcRes = await fetch(`${urlMatch[0]}/rest/v1/rpc/my_dashboard_target`, {
      method: "POST",
      headers: { ...headers, "Content-Type": "application/json" },
      body: "{}",
    });
    if (rpcRes.ok) console.log("ok   migration probe my_dashboard_target RPC: applied");
    else warnings.push("migration probe my_dashboard_target RPC: NOT applied yet (migration 62)");
  } else {
    warnings.push("migration probes skipped: Supabase URL/key not found in src/lib/supabase.ts");
  }
} catch (e) {
  warnings.push(`migration probes skipped: ${e.message}`);
}

for (const w of warnings) console.log(`warn ${w}`);
if (failures.length) {
  console.error(`\nSMOKE FAILED (${failures.length}):`);
  for (const f of failures) console.error(`  FAIL ${f}`);
  process.exit(1);
}
console.log("\nSMOKE OK");
