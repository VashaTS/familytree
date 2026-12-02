using System.Net;
using System.Text;

namespace FamilyTree.Api.Import;

/// <summary>
/// Undoes two kinds of damage common in old PHP/MySQL data:
/// UTF-8 text that was stored through a latin1 connection (shows as "MichaÅ‚"), and
/// htmlspecialchars() applied before saving (shows as "&amp;quot;").
/// </summary>
public static class TextRepair
{
    private static readonly Encoding Cp1252;
    private static readonly Encoding Latin1 = Encoding.Latin1; // only used for chars ≤ 0xFF
    private static readonly Encoding Iso88592;
    private static readonly UTF8Encoding StrictUtf8 = new(false, throwOnInvalidBytes: true);

    static TextRepair()
    {
        Encoding.RegisterProvider(CodePagesEncodingProvider.Instance);
        Cp1252 = Encoding.GetEncoding(1252, EncoderFallback.ExceptionFallback, DecoderFallback.ExceptionFallback);
        Iso88592 = Encoding.GetEncoding("iso-8859-2");
    }

    /// <summary>Repairs encoding and decodes HTML entities. Returns null for empty values.</summary>
    public static string? Clean(string? value, bool decodeHtml = true)
    {
        if (value is null) return null;
        var s = FixEncoding(value);
        if (decodeHtml) s = WebUtility.HtmlDecode(s);
        s = s.Trim();
        return s.Length == 0 ? null : s;
    }

    public static string FixEncoding(string s)
    {
        // Double-encoded UTF-8: lead bytes of Polish letters show up as Ä, Å, Ã, Â.
        if (s.IndexOfAny(['Ä', 'Å', 'Ã', 'Â']) >= 0 && TryRoundTrip(s, out var fixedText))
        {
            return fixedText;
        }

        // ISO-8859-2 bytes read as Latin-1: ł → ³, ż → ¿, ś → ¶, ą → ±, ź → ¼.
        // These characters essentially never appear in Polish names or notes.
        if (s.IndexOfAny(['³', '¿', '¶', '±', '¼', '£', '¯', '¦', '¡', '¬']) >= 0 &&
            s.All(c => c <= 0xFF))
        {
            return Iso88592.GetString(Latin1.GetBytes(s));
        }
        return s;
    }

    /// <summary>
    /// Turns the text back into the bytes MySQL's "latin1" charset would have stored, then reads them as UTF-8.
    /// MySQL latin1 is Windows-1252 plus the five bytes 1252 leaves undefined (0x81, 0x8D, 0x8F, 0x90, 0x9D).
    /// </summary>
    private static bool TryRoundTrip(string s, out string result)
    {
        result = s;
        try
        {
            var bytes = new byte[s.Length];
            for (var i = 0; i < s.Length; i++)
            {
                var c = s[i];
                bytes[i] = c < 0x80 || c is >= (char)0xA0 and <= (char)0xFF || c is '\u0081' or '\u008D' or '\u008F' or '\u0090' or '\u009D'
                    ? (byte)c
                    : Cp1252.GetBytes([c])[0];
            }
            var decoded = StrictUtf8.GetString(bytes);
            if (decoded.Length >= s.Length) return false;
            result = decoded;
            return true;
        }
        catch (Exception e) when (e is EncoderFallbackException or DecoderFallbackException)
        {
            return false;
        }
    }
}
