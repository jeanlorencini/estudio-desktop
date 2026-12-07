using System.Text.Json.Nodes;

namespace BgDesk;

// Optional correlation metadata, never an authorization token. Other MCP clients need not set it.
internal static class SessionTag
{
    internal const string Variable = "ESTUDIO_BGDESK_SESSION";
    internal const string Field = "studioSession";
    internal static bool Valid(string? tag) => tag is { Length: 32 } && tag.All(c => c is >= '0' and <= '9' or >= 'a' and <= 'f');
    internal static bool Named(string? key) => key is { Length: > 0 and <= 64 } && key != "main" && !key.StartsWith("agent-", StringComparison.Ordinal)
        && key.All(c => char.IsLetterOrDigit(c) || c is '-' or '_' or '.');

    internal static void Stamp(JsonObject call, bool mcp)
    {
        call.Remove(Field); // Never take the session from a tool argument or CLI JSON.
        var tag = Environment.GetEnvironmentVariable(Variable);
        if (Valid(tag) && (mcp || Named((string?)call["layer"]))) call[Field] = tag;
    }

    internal static string? Read(JsonObject call) => call[Field] is JsonValue v && v.TryGetValue<string>(out var tag) && Valid(tag) ? tag : null;

    // An unowned layer cannot be adopted later. A name used by two tagged sessions becomes
    // unattributable until that layer instance ends. Untagged app activity never claims it.
    internal static string? Observe(string? original, string? request) => request == null || original == request ? original : null;
}
