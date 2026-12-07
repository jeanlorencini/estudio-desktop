import { readdirSync } from "node:fs";
import { execFileSync } from "node:child_process";

for (const file of readdirSync("src")) {
  if (file.endsWith(".js")) execFileSync(process.execPath, ["--check", `src/${file}`], { stdio: "inherit" });
}
console.log("ok");
