using FamilyTree.Api.Data;

namespace FamilyTree.Api.Domain;

public enum StepKind
{
    Parent,
    Child,
    Spouse,
}

/// <summary>One hop along the path: what the next person is to the previous one.</summary>
public record Step(StepKind Kind, Person To);

/// <summary>A named relation covering one or more steps, e.g. Parent+Parent = grandmother.</summary>
public record Term(string Pl, string PlGenitive, string En);

public record RelationshipResult(IReadOnlyList<Step> Path, IReadOnlyList<Term> Terms);

public static class RelationshipFinder
{
    /// <summary>Shortest path from <paramref name="from"/> to <paramref name="to"/> through parents, children and spouses.</summary>
    public static IReadOnlyList<Step>? FindPath(FamilyGraph g, int from, int to)
    {
        if (g.Get(from) is null || g.Get(to) is null) return null;
        if (from == to) return [];

        var previous = new Dictionary<int, Step?> { [from] = null };
        var prevPerson = new Dictionary<int, int>();
        var queue = new Queue<int>([from]);

        while (queue.Count > 0)
        {
            var current = g.Get(queue.Dequeue())!;
            foreach (var step in Neighbours(g, current))
            {
                if (previous.ContainsKey(step.To.Id)) continue;
                previous[step.To.Id] = step;
                prevPerson[step.To.Id] = current.Id;
                if (step.To.Id == to)
                {
                    var path = new List<Step>();
                    for (var id = to; id != from; id = prevPerson[id]) path.Add(previous[id]!);
                    path.Reverse();
                    return path;
                }
                queue.Enqueue(step.To.Id);
            }
        }
        return null;
    }

    private static IEnumerable<Step> Neighbours(FamilyGraph g, Person p)
    {
        if (g.Father(p) is { } f) yield return new Step(StepKind.Parent, f);
        if (g.Mother(p) is { } m) yield return new Step(StepKind.Parent, m);
        foreach (var c in g.Children(p.Id)) yield return new Step(StepKind.Child, c);
        foreach (var s in g.Spouses(p.Id)) yield return new Step(StepKind.Spouse, s.Spouse);
    }

    public static RelationshipResult? Find(FamilyGraph g, int from, int to)
    {
        var path = FindPath(g, from, to);
        return path is null ? null : new RelationshipResult(path, RelationshipNamer.Name(path));
    }
}

/// <summary>
/// Turns a path of steps into as few named relations as possible
/// ("father's mother's sister" rather than "parent parent parent child").
/// </summary>
public static class RelationshipNamer
{
    private const int MaxPatternLength = 8;

    public static IReadOnlyList<Term> Name(IReadOnlyList<Step> path)
    {
        var n = path.Count;
        // best[i] = cost of naming path[i..]: fewest terms first, then the most even split
        // (sum of squared term lengths), so "grandmother's brother" beats "great-grandfather's son".
        // choice[i] = length of the first term.
        var best = new (int Terms, int Squares)[n + 1];
        var choice = new int[n + 1];
        var unreachable = (int.MaxValue, int.MaxValue);
        for (var i = n - 1; i >= 0; i--)
        {
            best[i] = unreachable;
            for (var len = Math.Min(MaxPatternLength, n - i); len >= 1; len--)
            {
                if (TermFor(path, i, len) is null || best[i + len] == unreachable) continue;
                var cost = (best[i + len].Terms + 1, best[i + len].Squares + len * len);
                if (cost.CompareTo(best[i]) < 0)
                {
                    best[i] = cost;
                    choice[i] = len;
                }
            }
        }

        var terms = new List<Term>();
        for (var i = 0; i < n; i += choice[i]) terms.Add(TermFor(path, i, choice[i])!);
        return terms;
    }

    private static Term? TermFor(IReadOnlyList<Step> path, int start, int len)
    {
        var steps = path.Skip(start).Take(len).ToArray();
        var pattern = new string(steps.Select(s => s.Kind switch
        {
            StepKind.Parent => 'U',
            StepKind.Child => 'D',
            _ => 'S',
        }).ToArray());
        var female = steps[^1].To.Sex == Sex.Female;
        Term T(Term male, Term fem) => female ? fem : male;

        switch (pattern)
        {
            case "U": return T(new("ojciec", "ojca", "father"), new("matka", "matki", "mother"));
            case "D": return T(new("syn", "syna", "son"), new("córka", "córki", "daughter"));
            case "S": return T(new("mąż", "męża", "husband"), new("żona", "żony", "wife"));
            case "UD": return T(new("brat", "brata", "brother"), new("siostra", "siostry", "sister"));
            case "UUD":
                if (female) return new("ciotka", "ciotki", "aunt");
                // Polish distinguishes the father's brother (stryj) from the mother's (wuj).
                return steps[0].To.Sex == Sex.Male ? new("stryj", "stryja", "uncle") : new("wuj", "wuja", "uncle");
            case "UDD":
                var viaBrother = steps[1].To.Sex == Sex.Male;
                return (viaBrother, female) switch
                {
                    (true, false) => new("bratanek", "bratanka", "nephew"),
                    (true, true) => new("bratanica", "bratanicy", "niece"),
                    (false, false) => new("siostrzeniec", "siostrzeńca", "nephew"),
                    (false, true) => new("siostrzenica", "siostrzenicy", "niece"),
                };
            case "UUDD": return T(new("kuzyn", "kuzyna", "cousin"), new("kuzynka", "kuzynki", "cousin"));
            case "SU": return T(new("teść", "teścia", "father-in-law"), new("teściowa", "teściowej", "mother-in-law"));
            case "DS": return T(new("zięć", "zięcia", "son-in-law"), new("synowa", "synowej", "daughter-in-law"));
            case "UDS": return T(new("szwagier", "szwagra", "brother-in-law"), new("bratowa", "bratowej", "sister-in-law"));
            case "SUD": return T(new("szwagier", "szwagra", "brother-in-law"), new("szwagierka", "szwagierki", "sister-in-law"));
        }

        if (pattern.All(c => c == 'U') && len >= 2) return Ancestor(len, female);
        if (pattern.All(c => c == 'D') && len >= 2) return Descendant(len, female);
        return null;
    }

    private static Term Ancestor(int generations, bool female)
    {
        var pra = string.Concat(Enumerable.Repeat("pra", generations - 2));
        var great = string.Concat(Enumerable.Repeat("great-", generations - 2));
        return female
            ? new(pra + "babcia", pra + "babci", great + "grandmother")
            : new(pra + "dziadek", pra + "dziadka", great + "grandfather");
    }

    private static Term Descendant(int generations, bool female)
    {
        var pra = string.Concat(Enumerable.Repeat("pra", generations - 2));
        var great = string.Concat(Enumerable.Repeat("great-", generations - 2));
        return female
            ? new(pra + "wnuczka", pra + "wnuczki", great + "granddaughter")
            : new(pra + "wnuk", pra + "wnuka", great + "grandson");
    }

    /// <summary>"Maria to siostra dziadka Jana" — B is the last term, genitives run back towards A.</summary>
    public static string SentencePl(Person from, Person to, IReadOnlyList<Term> terms)
    {
        if (terms.Count == 0) return "";
        var parts = new List<string> { terms[^1].Pl };
        for (var i = terms.Count - 2; i >= 0; i--) parts.Add(terms[i].PlGenitive);
        parts.Add(PolishGrammar.Genitive(from.FirstName, from.Sex));
        return $"{to.FirstName} to {string.Join(' ', parts)}";
    }

    /// <summary>"Maria is Jan's grandfather's sister."</summary>
    public static string SentenceEn(Person from, Person to, IReadOnlyList<Term> terms)
    {
        if (terms.Count == 0) return "";
        var chain = string.Join("'s ", terms.Select(t => t.En));
        return $"{to.FirstName} is {from.FirstName}'s {chain}";
    }
}
