import { createServer } from "vite";
import { actual, apply, createKobidestekTestDb, periodActual, state } from "./kobidestek-test-db.mjs";
import { basis, delta, fixture, period } from "../tests/fixtures/kobidestek-sales.mjs";
import { compareSales, mergeSalesSnapshot } from "../src/kobidestekReconciliation.ts";

const db = await createKobidestekTestDb();
const server = await createServer({
  server: { host: "127.0.0.1", port: 1428, strictPort: true },
  plugins: [{
    name: "kobidestek-isolated-rehearsal",
    configureServer(vite) {
      vite.middlewares.use(async (req, res, next) => {
        if (!/^\/__kobidestek\/(initial|delta|state)$/.test(req.url?.split("?")[0] ?? "")) return next();
        res.setHeader("Content-Type", "application/json; charset=utf-8");
        res.setHeader("Cache-Control", "no-store");
        try {
          const url = new URL(req.url, "http://127.0.0.1");
          const kind = url.pathname.split("/").at(-1);
          if (req.method !== "GET" && (req.method !== "POST" || kind === "state")) {
            res.statusCode = 405;
            return res.end(JSON.stringify({ error: "İşlem desteklenmiyor." }));
          }
          const before = await state(db);
          if (kind === "delta" && !before.source) throw new Error("Önce ilk aktarımı uygulayın.");
          // Repeating the initial fixture never rolls back a later delta.
          const source = kind === "delta" ? mergeSalesSnapshot(before.source, delta)
            : before.source ?? fixture;
          const report = compareSales(source, period, basis, ["TEST-019"]);
          let result = null;
          if (req.method === "POST") {
            const revision = Number(url.searchParams.get("revision"));
            if (!url.searchParams.has("revision") || revision !== before.revision) throw new Error("Önizlemeyi yenileyin.");
            result = await apply(db, revision, source, report.projections);
          }
          res.end(JSON.stringify({ revision: result?.revision ?? before.revision, result,
            actual: await actual(db), actualPeriod: await periodActual(db, period), totals: report.totals, daily: report.daily, issues: report.issues, counts: report.counts }));
        } catch (error) {
          res.statusCode = 409;
          res.end(JSON.stringify({ error: error.message }));
        }
      });
    },
  }],
});
await server.listen();
server.printUrls();
console.log("KOBİ Destek provası: http://127.0.0.1:1428/kobidestek-rehearsal.html");
