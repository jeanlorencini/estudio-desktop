using System.Text.Json.Nodes;
using BgDesk;

// Contract only. Does not open a desktop, access a real pipe or send any input.
const string a = "0123456789abcdef0123456789abcdef", b = "1234567890abcdef1234567890abcdef";
static void Check(bool ok) { if (!ok) throw new Exception("Session tag contract failed"); }
foreach (var bad in new string?[]{null, "", "pi", a.ToUpperInvariant(), a + "0"}) Check(!SessionTag.Valid(bad));
var q = new JsonObject { ["layer"] = "agent-11111111", [SessionTag.Field] = b };
Environment.SetEnvironmentVariable(SessionTag.Variable, a);
SessionTag.Stamp(q, mcp: true);
Check(SessionTag.Read(JsonNode.Parse(q.ToJsonString())!.AsObject()) == a);
SessionTag.Stamp(q, mcp: false);
Check(!q.ContainsKey(SessionTag.Field));
foreach (var key in new[]{"main", "", "bad/name", new string('x',65)}) {
    q["layer"] = key;
    SessionTag.Stamp(q, mcp: false);
    Check(!q.ContainsKey(SessionTag.Field));
}
q["layer"] = "coleta";
SessionTag.Stamp(q, mcp: false);
Check(SessionTag.Read(q) == a);
Check(SessionTag.Observe(a, null) == a && SessionTag.Observe(a, a) == a);
Check(SessionTag.Observe(a, b) == null && SessionTag.Observe(null, a) == null);
Environment.SetEnvironmentVariable(SessionTag.Variable, null);
SessionTag.Stamp(q, mcp: true);
Check(!q.ContainsKey(SessionTag.Field));
Console.WriteLine("PASS: MCP, named CLI, reserved keys, standalone and conflicting sessions");
