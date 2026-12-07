import { createServer } from "node:http";
const port = Number(process.argv[2]);
createServer((q, r) => r.end("outro projeto " + port)).listen(port, () => console.log("sentinela", port, process.pid));
