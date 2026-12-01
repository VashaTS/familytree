using FamilyTree.Api.Data;
using Microsoft.EntityFrameworkCore;

namespace FamilyTree.Api.Domain;

public record SpouseLink(Person Spouse, Marriage Marriage);

/// <summary>
/// The whole family held in memory. A family tree has at most a few thousand people, so
/// walking relations in memory is far cheaper than the old site's query-per-person approach.
/// Instances are shared between requests and must be treated as read-only.
/// </summary>
public sealed class FamilyGraph
{
    private readonly Dictionary<int, Person> _people;
    private readonly Dictionary<int, List<Person>> _children = [];
    private readonly Dictionary<int, List<Person>> _godchildren = [];
    private readonly Dictionary<int, List<SpouseLink>> _spouses = [];

    public FamilyGraph(IEnumerable<Person> people, IEnumerable<Marriage> marriages)
    {
        _people = people.ToDictionary(p => p.Id);

        foreach (var p in _people.Values)
        {
            if (p.FatherId is int f && _people.ContainsKey(f)) Add(_children, f, p);
            if (p.MotherId is int m && _people.ContainsKey(m)) Add(_children, m, p);
            if (p.GodfatherId is int gf && _people.ContainsKey(gf)) Add(_godchildren, gf, p);
            if (p.GodmotherId is int gm && _people.ContainsKey(gm)) Add(_godchildren, gm, p);
        }
        foreach (var list in _children.Values.Concat(_godchildren.Values))
        {
            list.Sort(ByBirth);
        }

        foreach (var m in marriages.OrderBy(m => m.Order))
        {
            if (_people.TryGetValue(m.HusbandId, out var h) && _people.TryGetValue(m.WifeId, out var w))
            {
                Add(_spouses, h.Id, new SpouseLink(w, m));
                Add(_spouses, w.Id, new SpouseLink(h, m));
            }
        }
    }

    public IEnumerable<Person> People => _people.Values;
    public int Count => _people.Count;

    public Person? Get(int? id) => id is int i && _people.TryGetValue(i, out var p) ? p : null;
    public Person? Father(Person p) => Get(p.FatherId);
    public Person? Mother(Person p) => Get(p.MotherId);

    public IReadOnlyList<Person> Children(int id) => _children.GetValueOrDefault(id) ?? [];
    public IReadOnlyList<Person> Godchildren(int id) => _godchildren.GetValueOrDefault(id) ?? [];
    public IReadOnlyList<SpouseLink> Spouses(int id) => _spouses.GetValueOrDefault(id) ?? [];

    /// <summary>Distinct descendants exactly <paramref name="depth"/> generations down (2 = grandchildren).</summary>
    public int CountDescendantsAt(int id, int depth)
    {
        var level = new HashSet<int> { id };
        for (var i = 0; i < depth && level.Count > 0; i++)
        {
            level = level.SelectMany(Children).Select(c => c.Id).ToHashSet();
        }
        return level.Count;
    }

    /// <summary>
    /// The surname to display. Married women show their latest husband's surname with the
    /// maiden name in brackets, unless an explicit override is stored (same rule as the old site).
    /// </summary>
    public string? DisplaySurname(Person p)
    {
        if (!string.IsNullOrWhiteSpace(p.SurnameOverride)) return p.SurnameOverride;
        if (p.Sex == Sex.Female)
        {
            var husband = Spouses(p.Id).LastOrDefault()?.Spouse;
            if (husband?.LastName is { } married && married != p.LastName)
            {
                return p.LastName is null ? married : $"{married} ({p.LastName})";
            }
        }
        return p.LastName;
    }

    private static int ByBirth(Person a, Person b)
    {
        var c = (a.BirthYear ?? int.MaxValue).CompareTo(b.BirthYear ?? int.MaxValue);
        return c != 0 ? c : string.CompareOrdinal(a.FirstName, b.FirstName);
    }

    private static void Add<T>(Dictionary<int, List<T>> map, int key, T value)
    {
        if (!map.TryGetValue(key, out var list)) map[key] = list = [];
        list.Add(value);
    }
}

/// <summary>Caches two graphs (everyone, and visible people only) until data changes.</summary>
public sealed class FamilyGraphProvider(IServiceScopeFactory scopes)
{
    private readonly SemaphoreSlim _gate = new(1, 1);
    private FamilyGraph? _all;
    private FamilyGraph? _visible;
    private int _version;

    public async Task<FamilyGraph> GetAsync(bool includeHidden)
    {
        var cached = includeHidden ? _all : _visible;
        if (cached is not null) return cached;

        await _gate.WaitAsync();
        try
        {
            if ((includeHidden ? _all : _visible) is { } again) return again;
            var version = _version;

            using var scope = scopes.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<FamilyDbContext>();
            var people = await db.People.AsNoTracking().ToListAsync();
            var marriages = await db.Marriages.AsNoTracking().ToListAsync();

            var all = new FamilyGraph(people, marriages);
            var visible = new FamilyGraph(people.Where(p => p.IsVisible), marriages);
            if (version == _version)
            {
                _all = all;
                _visible = visible;
            }
            return includeHidden ? all : visible;
        }
        finally
        {
            _gate.Release();
        }
    }

    public void Invalidate()
    {
        Interlocked.Increment(ref _version);
        _all = null;
        _visible = null;
    }
}
