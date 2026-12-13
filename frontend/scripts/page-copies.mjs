// A copy of the app at each page address, so a refresh or sign-in return
// opens the app even on hosts without a "send every page to index.html" rule.
import { copyFileSync, mkdirSync } from "node:fs";

for (const page of ["login", "auth/callback", "handler", "claimant", "customer"]) {
  mkdirSync(`dist/${page}`, { recursive: true });
  copyFileSync("dist/index.html", `dist/${page}/index.html`);
}
