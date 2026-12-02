using System.Globalization;
using System.Text;
using FamilyTree.Api.Auth;
using FamilyTree.Api.Data;
using FamilyTree.Api.Domain;
using FamilyTree.Api.Photos;
using Microsoft.EntityFrameworkCore;

namespace FamilyTree.Api.Endpoints;

public static class PeopleEndpoints
{
    public record SpouseInput(int PersonId, string? Note);

    public record PersonInput(
        string? FirstName, string? LastName, string? SurnameOverride,
        int? BirthYear, int? DeathYear, Sex Sex, int Generation,
        int? FatherId, int? MotherId, int? GodfatherId, int? GodmotherId,
        string? Address, string? Notes, bool IsVisible,
        IReadOnlyList<SpouseInput>? Spouses);

    public static void MapPeopleEndpoints(this IEndpointRouteBuilder app)
    {
        var g = app.MapGroup("/api/people");

        g.MapGet("/search", async (string? q, string? first, string? last, bool? exact, int? limit,
            HttpContext http, FamilyGraphProvider graphs) =>
        {
            var graph = await graphs.GetAsync(http.User.CanViewHidden());
            var max = Math.Clamp(limit ?? 200, 1, 500);
            IEnumerable<Person> hits;

            if (!string.IsNullOrWhiteSpace(q))
            {
                // Autocomplete: every word must start a word of "first last surnameOverride".
                var words = Normalize(q).Split(' ', StringSplitOptions.RemoveEmptyEntries);
                hits = graph.People.Where(p =>
                {
                    var hay = Normalize($"{p.FirstName} {p.LastName} {graph.DisplaySurname(p)}")
                        .Split(' ', StringSplitOptions.RemoveEmptyEntries);
                    return words.All(w => hay.Any(h => h.StartsWith(w, StringComparison.Ordinal)));
                });
            }
            else
            {
                var f = Normalize(first);
                var l = Normalize(last);
                if (f.Length == 0 && l.Length == 0) return Results.Ok(Array.Empty<PersonSummary>());
                bool Match(string? value, string wanted) => wanted.Length == 0 ||
                    (exact == true ? Normalize(value) == wanted : Normalize(value).Contains(wanted, StringComparison.Ordinal));
                hits = graph.People.Where(p => Match(p.FirstName, f) &&
                    (Match(p.LastName, l) || Match(graph.DisplaySurname(p), l)));
            }

            var result = hits
                .OrderBy(p => p.FirstName, StringComparer.Create(CultureInfo.GetCultureInfo("pl-PL"), true))
                .ThenBy(p => p.LastName, StringComparer.Create(CultureInfo.GetCultureInfo("pl-PL"), true))
                .ThenBy(p => p.BirthYear)
                .Take(max)
                .Select(p => Dto.Summary(graph, p));
            return Results.Ok(result);
        });

        g.MapGet("/{id:int}", async (int id, HttpContext http, FamilyGraphProvider graphs, FamilyDbContext db) =>
        {
            var graph = await graphs.GetAsync(http.User.CanViewHidden());
            if (graph.Get(id) is not { } p) return Results.NotFound();

            var photos = await db.PhotoTags.AsNoTracking()
                .Where(t => t.PersonId == id)
                .Join(db.Photos, t => t.PhotoId, ph => ph.Id, (t, ph) => ph)
                .OrderByDescending(ph => ph.Year).ThenByDescending(ph => ph.Id)
                .ToListAsync();

            var children = graph.Children(id);
            return Results.Ok(new PersonDetail(
                Dto.Full(graph, p),
                Dto.RefOrNull(graph, graph.Father(p)),
                Dto.RefOrNull(graph, graph.Mother(p)),
                Dto.RefOrNull(graph, graph.Get(p.GodfatherId)),
                Dto.RefOrNull(graph, graph.Get(p.GodmotherId)),
                graph.Spouses(id).Select(s => new SpouseDto(Dto.Ref(graph, s.Spouse), s.Marriage.Note, s.Marriage.Order)).ToList(),
                children.Select(c => Dto.Ref(graph, c)).ToList(),
                graph.Godchildren(id).Select(c => Dto.Ref(graph, c)).ToList(),
                graph.CountDescendantsAt(id, 2),
                graph.CountDescendantsAt(id, 3),
                photos.Where(ph => ph.Kind == PhotoKind.Portrait)
                    .Select(ph => new PortraitDto(ph.Id, ph.Year, ph.IsWedding, ph.IsCommunion)).ToList(),
                photos.Where(ph => ph.Kind == PhotoKind.Group)
                    .OrderBy(ph => ph.Year)
                    .Select(ph => new GroupPhotoRef(ph.Id, ph.Year, ph.Description)).ToList()));
        });

        g.MapGet("/{id:int}/ancestors", async (int id, int? generations, HttpContext http,
            FamilyGraphProvider graphs, FamilyDbContext db) =>
        {
            var graph = await graphs.GetAsync(http.User.CanViewHidden());
            if (graph.Get(id) is not { } p) return Results.NotFound();
            var depth = Math.Clamp(generations ?? 4, 1, 7);
            var portraits = await LatestPortraitsAsync(db);

            AncestorNode Build(Person person, int level) => new(
                Dto.Ref(graph, person),
                portraits.TryGetValue(person.Id, out var portraitId) ? portraitId : null,
                level < depth && graph.Father(person) is { } f ? Build(f, level + 1) : null,
                level < depth && graph.Mother(person) is { } m ? Build(m, level + 1) : null);

            return Results.Ok(Build(p, 1));
        });

        g.MapGet("/{id:int}/descendants", async (int id, int? generations, HttpContext http, FamilyGraphProvider graphs) =>
        {
            var graph = await graphs.GetAsync(http.User.CanViewHidden());
            if (graph.Get(id) is not { } p) return Results.NotFound();
            var depth = Math.Clamp(generations ?? 3, 1, 10);

            DescendantNode Build(Person person, int level) => new(
                Dto.Ref(graph, person),
                graph.Spouses(person.Id).Select(s => Dto.Ref(graph, s.Spouse)).ToList(),
                level < depth ? graph.Children(person.Id).Select(c => Build(c, level + 1)).ToList() : []);

            return Results.Ok(Build(p, 0));
        });

        g.MapPost("/", async (PersonInput input, HttpContext http, FamilyDbContext db, FamilyGraphProvider graphs) =>
        {
            var graph = await graphs.GetAsync(includeHidden: true);
            var person = new Person();
            if (Validate(input, person, graph) is { } error) return Results.Problem(error, statusCode: 400);

            Apply(input, person, http.User.UserName());
            db.People.Add(person);
            await db.SaveChangesAsync();
            await SaveSpousesAsync(db, person, input.Spouses);
            db.Audit(http.User.UserName(), $"Added {person.FirstName} {person.LastName} (#{person.Id})");
            await db.SaveChangesAsync();
            graphs.Invalidate();
            return Results.Created($"/api/people/{person.Id}", new { person.Id });
        }).RequireAuthorization(Permissions.PersonAdd);

        g.MapPut("/{id:int}", async (int id, PersonInput input, HttpContext http, FamilyDbContext db, FamilyGraphProvider graphs) =>
        {
            var person = await db.People.FindAsync(id);
            if (person is null) return Results.NotFound();
            var graph = await graphs.GetAsync(includeHidden: true);
            if (Validate(input, person, graph) is { } error) return Results.Problem(error, statusCode: 400);

            Apply(input, person, http.User.UserName());
            await SaveSpousesAsync(db, person, input.Spouses);
            db.Audit(http.User.UserName(), $"Edited {person.FirstName} {person.LastName} (#{person.Id})");
            await db.SaveChangesAsync();
            graphs.Invalidate();
            return Results.NoContent();
        }).RequireAuthorization(Permissions.PersonEdit);

        g.MapDelete("/{id:int}", async (int id, HttpContext http, FamilyDbContext db,
            FamilyGraphProvider graphs, PhotoStorage storage) =>
        {
            var person = await db.People.FindAsync(id);
            if (person is null) return Results.NotFound();

            // Portraits that show only this person go with them.
            var portraits = await db.Photos
                .Where(ph => ph.Kind == PhotoKind.Portrait && ph.Tags.All(t => t.PersonId == id) && ph.Tags.Any())
                .ToListAsync();
            db.Photos.RemoveRange(portraits);
            db.People.Remove(person);
            db.Audit(http.User.UserName(), $"Deleted {person.FirstName} {person.LastName} (#{person.Id})");
            await db.SaveChangesAsync();
            foreach (var ph in portraits) storage.Delete(ph);
            graphs.Invalidate();
            return Results.NoContent();
        }).RequireAuthorization(Permissions.PersonDelete);

        app.MapGet("/api/relationship", async (int from, int to, HttpContext http, FamilyGraphProvider graphs) =>
        {
            var graph = await graphs.GetAsync(http.User.CanViewHidden());
            if (graph.Get(from) is not { } a || graph.Get(to) is not { } b) return Results.NotFound();
            var result = RelationshipFinder.Find(graph, from, to);
            return Results.Ok(new
            {
                From = Dto.Ref(graph, a),
                To = Dto.Ref(graph, b),
                Found = result is not null,
                Path = result?.Path.Select(s => new { s.Kind, Person = Dto.Ref(graph, s.To) }),
                Terms = result?.Terms.Select(t => new { t.Pl, t.En }),
                SentencePl = result is null ? null : RelationshipNamer.SentencePl(a, b, result.Terms),
                SentenceEn = result is null ? null : RelationshipNamer.SentenceEn(a, b, result.Terms),
            });
        });
    }

    /// <summary>Latest portrait id per person, for charts.</summary>
    public static async Task<Dictionary<int, int>> LatestPortraitsAsync(FamilyDbContext db)
    {
        var rows = await db.PhotoTags.AsNoTracking()
            .Join(db.Photos.Where(ph => ph.Kind == PhotoKind.Portrait), t => t.PhotoId, ph => ph.Id,
                (t, ph) => new { t.PersonId, ph.Id, ph.Year })
            .ToListAsync();
        return rows.GroupBy(r => r.PersonId)
            .ToDictionary(gr => gr.Key, gr => gr.OrderByDescending(r => r.Year).ThenByDescending(r => r.Id).First().Id);
    }

    private static string? Validate(PersonInput input, Person person, FamilyGraph graph)
    {
        var thisYear = DateTime.UtcNow.Year;
        if (input.FirstName?.Length > 60 || input.LastName?.Length > 80 || input.SurnameOverride?.Length > 80)
            return "A name is too long.";
        if (input.BirthYear is < 1000 or > 9999 || input.BirthYear > thisYear)
            return $"The birth year must be between 1000 and {thisYear}.";
        if (input.DeathYear is int d && (d > thisYear || d < (input.BirthYear ?? 1000)))
            return "The death year must be after the birth year and not in the future.";
        if (input.Generation is < 0 or > 50) return "The generation number is out of range.";

        string? CheckParent(int? id, Sex sex, string label)
        {
            if (id is null) return null;
            if (id == person.Id) return $"A person cannot be their own {label}.";
            if (graph.Get(id) is not { } parent) return $"The chosen {label} does not exist.";
            if (parent.Sex != sex) return $"The chosen {label} has the wrong sex.";
            if (parent.BirthYear is int pb && input.BirthYear is int cb && pb >= cb)
                return $"The {label} must be born before the child.";
            if (person.Id != 0 && IsDescendant(graph, parent.Id, person.Id))
                return $"The chosen {label} is a descendant of this person.";
            return null;
        }
        var error = CheckParent(input.FatherId, Sex.Male, "father") ?? CheckParent(input.MotherId, Sex.Female, "mother");
        if (error is not null) return error;

        if (input.GodfatherId is int gf && graph.Get(gf)?.Sex != Sex.Male) return "The godfather must be a man.";
        if (input.GodmotherId is int gm && graph.Get(gm)?.Sex != Sex.Female) return "The godmother must be a woman.";

        foreach (var s in input.Spouses ?? [])
        {
            if (s.PersonId == person.Id) return "A person cannot marry themselves.";
            if (graph.Get(s.PersonId) is not { } spouse) return "A chosen spouse does not exist.";
            if (spouse.Sex == input.Sex) return "Spouses are stored as husband and wife, so they need opposite sexes.";
            if (s.Note?.Length > 60) return "A marriage note is too long.";
        }
        return null;
    }

    private static bool IsDescendant(FamilyGraph graph, int candidate, int ancestor)
    {
        var stack = new Stack<int>([ancestor]);
        var seen = new HashSet<int>();
        while (stack.Count > 0)
        {
            foreach (var child in graph.Children(stack.Pop()))
            {
                if (child.Id == candidate) return true;
                if (seen.Add(child.Id)) stack.Push(child.Id);
            }
        }
        return false;
    }

    private static void Apply(PersonInput input, Person p, string editor)
    {
        p.FirstName = Clean(input.FirstName);
        p.LastName = Clean(input.LastName);
        p.SurnameOverride = Clean(input.SurnameOverride);
        p.BirthYear = input.BirthYear;
        p.DeathYear = input.DeathYear;
        p.Sex = input.Sex;
        p.Generation = input.Generation;
        p.FatherId = input.FatherId;
        p.MotherId = input.MotherId;
        p.GodfatherId = input.GodfatherId;
        p.GodmotherId = input.GodmotherId;
        p.Address = Clean(input.Address);
        p.Notes = Clean(input.Notes);
        p.IsVisible = input.IsVisible;
        p.LastEditedBy = editor;
        p.UpdatedAt = DateTime.UtcNow;
    }

    /// <summary>Replaces this person's marriages with the given list, in order.</summary>
    private static async Task SaveSpousesAsync(FamilyDbContext db, Person p, IReadOnlyList<SpouseInput>? spouses)
    {
        if (spouses is null) return;
        var isHusband = p.Sex == Sex.Male;
        var existing = await db.Marriages.Where(m => m.HusbandId == p.Id || m.WifeId == p.Id).ToListAsync();
        db.Marriages.RemoveRange(existing);
        await db.SaveChangesAsync();

        var order = 1;
        foreach (var s in spouses.DistinctBy(s => s.PersonId))
        {
            var husbandId = isHusband ? p.Id : s.PersonId;
            var wifeId = isHusband ? s.PersonId : p.Id;
            // For a wife, keep the husband's own numbering of his marriages where it existed.
            var previous = existing.FirstOrDefault(m => m.HusbandId == husbandId && m.WifeId == wifeId);
            db.Marriages.Add(new Marriage
            {
                HusbandId = husbandId,
                WifeId = wifeId,
                Order = isHusband ? order++ : previous?.Order ?? 1,
                Note = Clean(s.Note),
            });
        }
    }

    private static string? Clean(string? s) => string.IsNullOrWhiteSpace(s) ? null : s.Trim();

    /// <summary>Lower-case without diacritics, so "lukasz" finds "Łukasz".</summary>
    public static string Normalize(string? s)
    {
        if (string.IsNullOrWhiteSpace(s)) return "";
        var decomposed = s.Trim().ToLowerInvariant().Replace('ł', 'l').Normalize(NormalizationForm.FormD);
        var sb = new StringBuilder(decomposed.Length);
        foreach (var c in decomposed)
        {
            if (CharUnicodeInfo.GetUnicodeCategory(c) != UnicodeCategory.NonSpacingMark) sb.Append(c);
        }
        return sb.ToString();
    }
}
