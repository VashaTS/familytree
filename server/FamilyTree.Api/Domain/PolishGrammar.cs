using FamilyTree.Api.Data;

namespace FamilyTree.Api.Domain;

/// <summary>Polish first-name declension, ported and extended from the old odmiana_m / odmiana_k.</summary>
public static class PolishGrammar
{
    /// <summary>Genitive ("of X") form of a first name: Jan → Jana, Maria → Marii.</summary>
    public static string Genitive(string? name, Sex sex)
    {
        if (string.IsNullOrWhiteSpace(name)) return name ?? "";
        return sex == Sex.Female ? FemaleGenitive(name) : MaleGenitive(name);
    }

    private static string MaleGenitive(string name)
    {
        var lower = name.ToLowerInvariant();
        string Cut(int n) => name[..^n];

        if (lower.EndsWith("eł")) return Cut(2) + "ła";          // Paweł → Pawła
        if (lower.EndsWith("ał")) return name + "a";             // Michał → Michała
        if (lower.EndsWith("ni")) return name + "ego";           // Antoni → Antoniego
        if (lower.EndsWith("y")) return Cut(1) + "ego";          // Walenty, Alojzy, Ignacy → -ego
        if (lower.EndsWith("ek")) return Cut(2) + "ka";          // Marek, Franciszek → Marka
        if (lower.EndsWith("er")) return Cut(2) + "ra";          // Kacper → Kacpra
        if (lower.EndsWith("a")) return Cut(1) + "y";            // Kuba, Barnaba → Kuby
        if (lower.EndsWith("o")) return Cut(1) + "a";            // Bruno → Bruna
        return name + "a";                                        // Jan → Jana, Józef → Józefa
    }

    private static string FemaleGenitive(string name)
    {
        var lower = name.ToLowerInvariant();
        if (!lower.EndsWith('a')) return name;                    // Miriam, Beatrycze: indeclinable
        var beforeLast = lower.Length >= 2 ? lower[^2] : ' ';
        return "ijglk".Contains(beforeLast)
            ? name[..^1] + "i"                                    // Maria → Marii, Olga → Olgi, Alicja → Alicji
            : name[..^1] + "y";                                   // Anna → Anny, Teresa → Teresy
    }
}
