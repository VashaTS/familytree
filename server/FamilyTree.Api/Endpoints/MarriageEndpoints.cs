using FamilyTree.Api.Auth;
using FamilyTree.Api.Data;
using FamilyTree.Api.Domain;
using Microsoft.EntityFrameworkCore;

namespace FamilyTree.Api.Endpoints;

/// <summary>The list of marriages without a wedding date, and filling the dates in one by one.</summary>
public static class MarriageEndpoints
{
    /// <param name="WeddingPhotoYear">Clue: year of a wedding portrait of either spouse.</param>
    /// <param name="FirstChildYear">Clue: birth year of the couple's oldest child.</param>
    public record UndatedMarriage(PersonRef Husband, PersonRef Wife, int? WeddingPhotoYear, int? FirstChildYear);

    public record DateInput(string? Note);

    public static void MapMarriageEndpoints(this IEndpointRouteBuilder app)
    {
        var g = app.MapGroup("/api/marriages").RequireAuthorization(Permissions.PersonEdit);

        g.MapGet("/undated", async (HttpContext http, FamilyDbContext db, FamilyGraphProvider graphs) =>
        {
            var graph = await graphs.GetAsync(http.User.CanViewHidden());
            var weddingPhotos = await db.Photos.AsNoTracking()
                .Where(p => p.Kind == PhotoKind.Portrait && p.IsWedding && p.Year != null)
                .SelectMany(p => p.Tags, (p, t) => new { t.PersonId, Year = p.Year!.Value })
                .ToListAsync();
            var photoYears = weddingPhotos.GroupBy(x => x.PersonId).ToDictionary(x => x.Key, x => x.Min(y => y.Year));

            // With several marriages we cannot tell which wedding the photo shows.
            int? PhotoYear(Person p) =>
                graph.Spouses(p.Id).Count == 1 && photoYears.TryGetValue(p.Id, out var year) ? year : null;

            return graph.People
                .Where(p => p.Sex == Sex.Male)
                .SelectMany(h => graph.Spouses(h.Id)
                    .Where(s => s.Marriage.HusbandId == h.Id && string.IsNullOrWhiteSpace(s.Marriage.Note))
                    .Select(s => new UndatedMarriage(
                        Dto.Ref(graph, h), Dto.Ref(graph, s.Spouse),
                        PhotoYear(h) ?? PhotoYear(s.Spouse),
                        graph.Children(h.Id).Where(c => c.MotherId == s.Spouse.Id).Min(c => c.BirthYear))))
                .ToList();
        });

        // Keyed by the couple: editing a person recreates their marriage rows, so row ids do not last.
        g.MapPut("/{husbandId:int}/{wifeId:int}", async (int husbandId, int wifeId, DateInput input,
            HttpContext http, FamilyDbContext db, FamilyGraphProvider graphs) =>
        {
            var note = input.Note?.Trim();
            if (string.IsNullOrEmpty(note)) return Results.Problem("Enter a wedding date.", statusCode: 400);
            if (note.Length > 60) return Results.Problem("A marriage note is too long.", statusCode: 400);

            var graph = await graphs.GetAsync(http.User.CanViewHidden());
            if (graph.Get(husbandId) is not { } husband || graph.Get(wifeId) is not { } wife) return Results.NotFound();
            var marriage = await db.Marriages.SingleOrDefaultAsync(m => m.HusbandId == husbandId && m.WifeId == wifeId);
            if (marriage is null) return Results.NotFound();

            marriage.Note = note;
            db.Audit(http.User.UserName(),
                $"Set wedding date of {husband.FirstName} {husband.LastName} (#{husbandId}) and {wife.FirstName} {wife.LastName} (#{wifeId}): {note}");
            await db.SaveChangesAsync();
            graphs.Invalidate();
            return Results.NoContent();
        });
    }
}
