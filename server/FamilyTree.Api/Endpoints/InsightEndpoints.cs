using FamilyTree.Api.Auth;
using FamilyTree.Api.Data;
using FamilyTree.Api.Domain;
using Microsoft.EntityFrameworkCore;

namespace FamilyTree.Api.Endpoints;

/// <summary>Statistics, the year view and the data-quality report.</summary>
public static class InsightEndpoints
{
    public static void MapInsightEndpoints(this IEndpointRouteBuilder app)
    {
        app.MapGet("/api/stats", async (HttpContext http, FamilyGraphProvider graphs) =>
        {
            var g = await graphs.GetAsync(http.User.CanViewHidden());
            var withLifespan = g.People
                .Where(p => p.BirthYear is not null && p.DeathYear is not null && p.DeathYear >= p.BirthYear)
                .ToList();

            var longestLived = withLifespan
                .OrderByDescending(p => p.DeathYear - p.BirthYear).ThenBy(p => p.BirthYear)
                .Take(5)
                .Select(p => new { Person = Dto.Ref(g, p), Age = p.DeathYear - p.BirthYear });

            // Couples (or single parents) with the most children.
            var mostChildren = g.People
                .Where(p => p.FatherId is not null || p.MotherId is not null)
                .GroupBy(p => (p.FatherId, p.MotherId))
                .Select(gr => new { gr.Key, Count = gr.Count() })
                .OrderByDescending(x => x.Count)
                .Take(5)
                .Select(x => new
                {
                    Parents = new[] { g.Get(x.Key.FatherId), g.Get(x.Key.MotherId) }
                        .Where(p => p is not null).Select(p => Dto.Ref(g, p!)),
                    x.Count,
                });

            var mostGrandchildren = g.People
                .Select(p => new { Person = p, Count = g.CountDescendantsAt(p.Id, 2) })
                .Where(x => x.Count > 0)
                .OrderByDescending(x => x.Count).ThenBy(x => x.Person.BirthYear)
                .Take(5)
                .Select(x => new { Person = Dto.Ref(g, x.Person), x.Count });

            object CommonNames(Sex sex) => g.People
                .Where(p => p.Sex == sex && !string.IsNullOrWhiteSpace(p.FirstName))
                .GroupBy(p => p.FirstName!)
                .Select(gr => new { Name = gr.Key, Count = gr.Count() })
                .OrderByDescending(x => x.Count).ThenBy(x => x.Name)
                .Take(8);

            var lifespans = withLifespan
                .GroupBy(p => p.DeathYear!.Value - p.BirthYear!.Value)
                .Select(gr => new { Age = gr.Key, Count = gr.Count() })
                .OrderBy(x => x.Age);

            return Results.Ok(new
            {
                LongestLived = longestLived,
                MostChildren = mostChildren,
                MostGrandchildren = mostGrandchildren,
                CommonMaleNames = CommonNames(Sex.Male),
                CommonFemaleNames = CommonNames(Sex.Female),
                Lifespans = lifespans,
                PeopleWithLifespan = withLifespan.Count,
            });
        });

        app.MapGet("/api/years/{year:int}", async (int year, HttpContext http, FamilyGraphProvider graphs, FamilyDbContext db) =>
        {
            var g = await graphs.GetAsync(http.User.CanViewHidden());
            var cmp = StringComparer.Create(System.Globalization.CultureInfo.GetCultureInfo("pl-PL"), true);
            var photos = await db.Photos.AsNoTracking()
                .Where(p => p.Kind == PhotoKind.Group && p.Year == year)
                .Select(p => new GroupPhotoRef(p.Id, p.Year, p.Description))
                .ToListAsync();
            return Results.Ok(new
            {
                Year = year,
                Born = g.People.Where(p => p.BirthYear == year).OrderBy(p => p.FirstName, cmp).Select(p => Dto.Summary(g, p)),
                Died = g.People.Where(p => p.DeathYear == year).OrderBy(p => p.FirstName, cmp).Select(p => Dto.Summary(g, p)),
                Photos = photos,
            });
        });

        app.MapGet("/api/quality", async (FamilyGraphProvider graphs) =>
        {
            var g = await graphs.GetAsync(includeHidden: true);
            var thisYear = DateTime.UtcNow.Year;

            var youngParents = g.People
                .Where(c => c.BirthYear is not null)
                .SelectMany(c => new[] { g.Father(c), g.Mother(c) }
                    .Where(p => p?.BirthYear is not null)
                    .Select(p => new { Parent = p!, Child = c, Age = c.BirthYear!.Value - p!.BirthYear!.Value }))
                .Where(x => x.Age < 16 || x.Age > 60)
                .OrderBy(x => x.Age)
                .Select(x => new { Parent = Dto.Ref(g, x.Parent), Child = Dto.Ref(g, x.Child), x.Age });

            var diedBeforeChild = g.People
                .Where(c => c.BirthYear is not null)
                .SelectMany(c => new[] { g.Mother(c), g.Father(c) }
                    .Where(p => p?.DeathYear is not null &&
                        // A father can die up to a year before the birth; a mother cannot.
                        p.DeathYear < c.BirthYear - (p.Sex == Sex.Male ? 1 : 0))
                    .Select(p => new { Parent = Dto.Ref(g, p!), Child = Dto.Ref(g, c) }));

            var generationMismatch = g.People
                .Where(p => p.Sex == Sex.Male)
                .SelectMany(h => g.Spouses(h.Id)
                    .Where(s => s.Spouse.Generation != h.Generation)
                    .Select(s => new { Husband = Dto.Ref(g, h), Wife = Dto.Ref(g, s.Spouse), HusbandGeneration = h.Generation, WifeGeneration = s.Spouse.Generation }));

            return Results.Ok(new
            {
                UnknownNames = g.People.Where(p => p.FirstName is null || p.LastName is null).Select(p => Dto.Ref(g, p)),
                ProbablyDeceased = g.People
                    .Where(p => p.DeathYear is null && p.BirthYear is int b && thisYear - b > 95)
                    .OrderBy(p => p.BirthYear)
                    .Select(p => new { Person = Dto.Ref(g, p), Age = thisYear - p.BirthYear }),
                UnusualParentAge = youngParents,
                ParentDiedBeforeBirth = diedBeforeChild,
                GenerationMismatch = generationMismatch,
                Hidden = g.People.Where(p => !p.IsVisible).Select(p => Dto.Ref(g, p)),
            });
        }).RequireAuthorization(Permissions.ManageSite);
    }
}
