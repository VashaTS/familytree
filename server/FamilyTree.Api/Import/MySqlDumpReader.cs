using System.Text;
using System.Text.RegularExpressions;

namespace FamilyTree.Api.Import;

/// <summary>
/// Reads table rows out of a mysqldump / phpMyAdmin .sql file without needing a MySQL server.
/// Understands CREATE TABLE (for column names) and INSERT INTO ... VALUES (...), (...);
/// </summary>
public sealed partial class MySqlDumpReader
{
    private readonly Dictionary<string, List<string>> _columns = new(StringComparer.OrdinalIgnoreCase);
    private readonly Dictionary<string, List<Dictionary<string, string?>>> _rows = new(StringComparer.OrdinalIgnoreCase);

    public IReadOnlyCollection<string> Tables => _rows.Keys.Union(_columns.Keys, StringComparer.OrdinalIgnoreCase).ToList();

    public IReadOnlyList<Dictionary<string, string?>> Rows(string table) =>
        _rows.TryGetValue(table, out var rows) ? rows : [];

    public static MySqlDumpReader Load(string path) => Parse(DecodeFile(File.ReadAllBytes(path)));

    /// <summary>UTF-8 if the bytes are valid UTF-8, otherwise Windows-1250 (Central European).</summary>
    public static string DecodeFile(byte[] bytes)
    {
        try
        {
            var text = new UTF8Encoding(false, throwOnInvalidBytes: true).GetString(bytes);
            return text.TrimStart('﻿');
        }
        catch (DecoderFallbackException)
        {
            Encoding.RegisterProvider(CodePagesEncodingProvider.Instance);
            return Encoding.GetEncoding(1250).GetString(bytes);
        }
    }

    public static MySqlDumpReader Parse(string sql)
    {
        var reader = new MySqlDumpReader();
        foreach (var statement in SplitStatements(sql))
        {
            var s = statement.TrimStart();
            if (CreateTableRegex().Match(s) is { Success: true } create)
            {
                reader._columns[create.Groups[1].Value] = ParseColumnNames(s[create.Length..]);
            }
            else if (InsertRegex().Match(s) is { Success: true } insert)
            {
                reader.AddInsert(insert, s[insert.Length..]);
            }
        }
        return reader;
    }

    private void AddInsert(Match head, string valuesPart)
    {
        var table = head.Groups[1].Value;
        var columns = head.Groups[2].Success
            ? head.Groups[2].Value.Split(',').Select(c => c.Trim().Trim('`', '"', ' ')).ToList()
            : _columns.GetValueOrDefault(table);
        if (!_rows.TryGetValue(table, out var rows)) _rows[table] = rows = [];

        foreach (var tuple in ParseTuples(valuesPart))
        {
            var row = new Dictionary<string, string?>(StringComparer.OrdinalIgnoreCase);
            for (var i = 0; i < tuple.Count; i++)
            {
                var name = columns is not null && i < columns.Count ? columns[i] : $"col{i}";
                row[name] = tuple[i];
            }
            rows.Add(row);
        }
    }

    /// <summary>Splits on semicolons that are outside strings and comments.</summary>
    internal static IEnumerable<string> SplitStatements(string sql)
    {
        var sb = new StringBuilder();
        var i = 0;
        while (i < sql.Length)
        {
            var c = sql[i];
            // Comments: "-- ...", "# ...", "/* ... */" (but keep nothing from them).
            if ((c == '-' && i + 2 < sql.Length && sql[i + 1] == '-' && char.IsWhiteSpace(sql[i + 2])) || c == '#')
            {
                while (i < sql.Length && sql[i] != '\n') i++;
                continue;
            }
            if (c == '/' && i + 1 < sql.Length && sql[i + 1] == '*')
            {
                var end = sql.IndexOf("*/", i + 2, StringComparison.Ordinal);
                i = end < 0 ? sql.Length : end + 2;
                continue;
            }
            if (c is '\'' or '"' or '`')
            {
                var start = i;
                i = SkipQuoted(sql, i);
                sb.Append(sql, start, i - start);
                continue;
            }
            if (c == ';')
            {
                if (sb.ToString().Trim().Length > 0) yield return sb.ToString();
                sb.Clear();
                i++;
                continue;
            }
            sb.Append(c);
            i++;
        }
        if (sb.ToString().Trim().Length > 0) yield return sb.ToString();
    }

    /// <summary>Returns the index just after the closing quote.</summary>
    private static int SkipQuoted(string s, int i)
    {
        var quote = s[i++];
        while (i < s.Length)
        {
            if (s[i] == '\\' && quote != '`') { i += 2; continue; }
            if (s[i] == quote)
            {
                if (i + 1 < s.Length && s[i + 1] == quote) { i += 2; continue; }
                return i + 1;
            }
            i++;
        }
        return i;
    }

    private static List<string> ParseColumnNames(string body)
    {
        var open = body.IndexOf('(');
        if (open < 0) return [];
        var names = new List<string>();
        var depth = 0;
        var part = new StringBuilder();
        for (var i = open + 1; i < body.Length; i++)
        {
            var c = body[i];
            if (c is '\'' or '"' or '`')
            {
                var end = SkipQuoted(body, i);
                part.Append(body, i, end - i);
                i = end - 1;
                continue;
            }
            if (c == '(') depth++;
            if (c == ')')
            {
                if (depth == 0) { AddColumn(part.ToString(), names); break; }
                depth--;
            }
            if (c == ',' && depth == 0)
            {
                AddColumn(part.ToString(), names);
                part.Clear();
                continue;
            }
            part.Append(c);
        }
        return names;
    }

    private static void AddColumn(string definition, List<string> names)
    {
        var d = definition.Trim();
        if (d.Length == 0) return;
        var first = d.Split(' ', 2)[0];
        if (first.StartsWith('`') || first.StartsWith('"'))
        {
            names.Add(first.Trim('`', '"'));
            return;
        }
        var keywords = new[] { "PRIMARY", "KEY", "UNIQUE", "INDEX", "CONSTRAINT", "FULLTEXT", "FOREIGN", "SPATIAL", "CHECK" };
        if (!keywords.Contains(first, StringComparer.OrdinalIgnoreCase)) names.Add(first);
    }

    internal static IEnumerable<List<string?>> ParseTuples(string s)
    {
        var i = 0;
        while (i < s.Length)
        {
            while (i < s.Length && s[i] != '(') i++;
            if (i >= s.Length) yield break;
            i++;
            var tuple = new List<string?>();
            while (i < s.Length)
            {
                while (i < s.Length && char.IsWhiteSpace(s[i])) i++;
                if (i >= s.Length) break;
                if (s[i] == ')') { i++; break; }
                if (s[i] == ',') { i++; continue; }
                if (s[i] is '\'' or '"')
                {
                    var (value, next) = ReadString(s, i);
                    tuple.Add(value);
                    i = next;
                    continue;
                }
                // Bare token: number, NULL, 0x..., _binary'...' etc.
                var start = i;
                while (i < s.Length && s[i] != ',' && s[i] != ')') i++;
                var token = s[start..i].Trim();
                if (token.StartsWith("_binary", StringComparison.OrdinalIgnoreCase) || token.StartsWith("_utf8", StringComparison.OrdinalIgnoreCase))
                {
                    var q = s.IndexOfAny(['\'', '"'], start);
                    var (value, next) = ReadString(s, q);
                    tuple.Add(value);
                    i = next;
                    continue;
                }
                tuple.Add(token.Equals("NULL", StringComparison.OrdinalIgnoreCase) ? null : token);
            }
            yield return tuple;
        }
    }

    private static (string Value, int Next) ReadString(string s, int i)
    {
        var quote = s[i++];
        var sb = new StringBuilder();
        while (i < s.Length)
        {
            var c = s[i];
            if (c == '\\' && i + 1 < s.Length)
            {
                var e = s[i + 1];
                sb.Append(e switch
                {
                    'n' => '\n', 'r' => '\r', 't' => '\t', '0' => '\0', 'Z' => '\x1a', 'b' => '\b',
                    _ => e, // \' \" \\ \% \_ and anything else
                });
                i += 2;
                continue;
            }
            if (c == quote)
            {
                if (i + 1 < s.Length && s[i + 1] == quote) { sb.Append(quote); i += 2; continue; }
                return (sb.ToString(), i + 1);
            }
            sb.Append(c);
            i++;
        }
        return (sb.ToString(), i);
    }

    [GeneratedRegex(@"^CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?[`""]?(\w+)[`""]?", RegexOptions.IgnoreCase)]
    private static partial Regex CreateTableRegex();

    [GeneratedRegex(@"^INSERT\s+(?:IGNORE\s+)?INTO\s+[`""]?(\w+)[`""]?\s*(?:\(([^)]*)\))?\s*VALUES\s*", RegexOptions.IgnoreCase)]
    private static partial Regex InsertRegex();
}
