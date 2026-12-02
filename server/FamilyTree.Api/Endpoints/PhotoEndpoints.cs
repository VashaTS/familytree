using FamilyTree.Api.Auth;
using FamilyTree.Api.Data;
using FamilyTree.Api.Domain;
using FamilyTree.Api.Photos;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace FamilyTree.Api.Endpoints;

public static class PhotoEndpoints
{
    public record PhotoUpdate(int? Year, string? Description, PhotoCategory? Category, bool IsWedding, bool IsCommunion);
    public record TagInput(int[]? Polygon);

    public record TagDto(int PersonId, PersonRef Person, int[]? Polygon);
    public record PhotoDto(
        int Id, PhotoKind Kind, int? Year, string? Description, PhotoCategory? Category,
        bool IsWedding, bool IsCommunion, int Width, int Height, IReadOnlyList<TagDto> Tags);
    public record PhotoListItem(int Id, int? Year, string? Description, PhotoCategory? Category, int TagCount);

    /// <summary>Query and form values arrive in camelCase ("group"); match enum names case-insensitively.</summary>
    private static T? ParseEnum<T>(string? value) where T : struct, Enum =>
        Enum.TryParse<T>(value, ignoreCase: true, out var v) && Enum.IsDefined(v) ? v : null;

    public static void MapPhotoEndpoints(this IEndpointRouteBuilder app)
    {
        var g = app.MapGroup("/api/photos");

        g.MapGet("/", async (string? kind, string? category, int? year, FamilyDbContext db) =>
        {
            var wantedKind = ParseEnum<PhotoKind>(kind) ?? PhotoKind.Group;
            var wantedCategory = ParseEnum<PhotoCategory>(category);
            var query = db.Photos.AsNoTracking().Where(p => p.Kind == wantedKind);
            if (wantedCategory is not null) query = query.Where(p => p.Category == wantedCategory);
            if (year is not null) query = query.Where(p => p.Year == year);
            var list = await query
                .OrderByDescending(p => p.Year).ThenByDescending(p => p.Id)
                .Select(p => new PhotoListItem(p.Id, p.Year, p.Description, p.Category, p.Tags.Count))
                .ToListAsync();
            return Results.Ok(list);
        });

        g.MapGet("/{id:int}", async (int id, HttpContext http, FamilyDbContext db, FamilyGraphProvider graphs) =>
        {
            var graph = await graphs.GetAsync(http.User.CanViewHidden());
            var photo = await db.Photos.AsNoTracking().Include(p => p.Tags).FirstOrDefaultAsync(p => p.Id == id);
            if (photo is null || !CanSee(photo, graph)) return Results.NotFound();

            var tags = photo.Tags
                .Where(t => graph.Get(t.PersonId) is not null)
                .Select(t => new TagDto(t.PersonId, Dto.Ref(graph, graph.Get(t.PersonId)!), ParsePolygon(t.Polygon)))
                .ToList();
            return Results.Ok(new PhotoDto(photo.Id, photo.Kind, photo.Year, photo.Description, photo.Category,
                photo.IsWedding, photo.IsCommunion, photo.Width, photo.Height, tags));
        });

        g.MapGet("/{id:int}/image", async (int id, string? size, HttpContext http, FamilyDbContext db,
            FamilyGraphProvider graphs, PhotoStorage storage) =>
        {
            var photo = await db.Photos.AsNoTracking().Include(p => p.Tags).FirstOrDefaultAsync(p => p.Id == id);
            if (photo is null) return Results.NotFound();
            var graph = await graphs.GetAsync(http.User.CanViewHidden());
            if (!CanSee(photo, graph)) return Results.NotFound();

            var wanted = ParseEnum<PhotoSize>(size) ?? PhotoSize.Large;
            var path = await storage.GetFileAsync(photo, wanted, http.RequestAborted);
            if (path is null) return Results.NotFound();
            http.Response.Headers.CacheControl = "private, max-age=86400";
            return Results.File(path, "image/jpeg", enableRangeProcessing: false);
        });

        g.MapPost("/", async ([FromForm] IFormFile file, [FromForm(Name = "kind")] string kindText, [FromForm] int? personId,
            [FromForm] int? year, [FromForm] string? description, [FromForm(Name = "category")] string? categoryText,
            HttpContext http, FamilyDbContext db, PhotoStorage storage, FamilyGraphProvider graphs) =>
        {
            if (ParseEnum<PhotoKind>(kindText) is not { } kind)
                return Results.Problem("Unknown photo kind.", statusCode: 400);
            var category = ParseEnum<PhotoCategory>(categoryText);
            if (file.Length == 0 || file.Length > PhotoStorage.MaxUploadBytes)
                return Results.Problem($"Photos must be under {PhotoStorage.MaxUploadBytes / 1024 / 1024} MB.", statusCode: 400);
            if (kind == PhotoKind.Portrait)
            {
                var graph = await graphs.GetAsync(includeHidden: true);
                if (personId is null || graph.Get(personId) is null)
                    return Results.Problem("A portrait needs the person it shows.", statusCode: 400);
            }

            PhotoStorage.StoredImage stored;
            try
            {
                await using var stream = file.OpenReadStream();
                stored = await storage.SaveUploadAsync(stream, http.RequestAborted);
            }
            catch (InvalidImageException)
            {
                return Results.Problem("That file is not a supported image (JPEG, PNG, GIF, WebP...).", statusCode: 400);
            }

            var photo = new Photo
            {
                FileName = stored.FileName,
                Width = stored.Width,
                Height = stored.Height,
                Kind = kind,
                Year = year,
                Description = string.IsNullOrWhiteSpace(description) ? null : description.Trim(),
                Category = kind == PhotoKind.Group ? category : null,
                UploadedBy = http.User.UserName(),
                CreatedAt = DateTime.UtcNow,
            };
            if (kind == PhotoKind.Portrait) photo.Tags.Add(new PhotoTag { PersonId = personId!.Value });
            db.Photos.Add(photo);
            db.Audit(http.User.UserName(), kind == PhotoKind.Portrait
                ? $"Added a photo of person #{personId}"
                : $"Added group photo \"{photo.Description}\"");
            await db.SaveChangesAsync();
            return Results.Created($"/api/photos/{photo.Id}", new { photo.Id });
        }).RequireAuthorization(Permissions.PhotoAdd).DisableAntiforgery();

        g.MapPut("/{id:int}", async (int id, PhotoUpdate input, HttpContext http, FamilyDbContext db) =>
        {
            var photo = await db.Photos.FindAsync(id);
            if (photo is null) return Results.NotFound();
            if (input.Year is < 1800 || input.Year > DateTime.UtcNow.Year)
                return Results.Problem("That year looks wrong.", statusCode: 400);
            photo.Year = input.Year;
            photo.Description = string.IsNullOrWhiteSpace(input.Description) ? null : input.Description.Trim();
            photo.Category = photo.Kind == PhotoKind.Group ? input.Category : null;
            photo.IsWedding = input.IsWedding;
            photo.IsCommunion = input.IsCommunion;
            db.Audit(http.User.UserName(), $"Edited photo #{id}");
            await db.SaveChangesAsync();
            return Results.NoContent();
        }).RequireAuthorization(Permissions.PhotoEdit);

        g.MapDelete("/{id:int}", async (int id, HttpContext http, FamilyDbContext db, PhotoStorage storage) =>
        {
            var photo = await db.Photos.FindAsync(id);
            if (photo is null) return Results.NotFound();
            db.Photos.Remove(photo);
            db.Audit(http.User.UserName(), $"Deleted photo #{id} ({photo.Description})");
            await db.SaveChangesAsync();
            storage.Delete(photo);
            return Results.NoContent();
        }).RequireAuthorization(Permissions.PhotoDelete);

        g.MapPut("/{id:int}/tags/{personId:int}", async (int id, int personId, TagInput input, HttpContext http,
            FamilyDbContext db, FamilyGraphProvider graphs) =>
        {
            var photo = await db.Photos.Include(p => p.Tags).FirstOrDefaultAsync(p => p.Id == id);
            if (photo is null) return Results.NotFound();
            var graph = await graphs.GetAsync(includeHidden: true);
            if (graph.Get(personId) is null) return Results.Problem("That person does not exist.", statusCode: 400);

            var polygon = input.Polygon ?? [];
            if (polygon.Length % 2 != 0 || polygon.Length is > 0 and < 6 || polygon.Length > 200)
                return Results.Problem("An outline needs at least 3 points.", statusCode: 400);
            if (polygon.Where((v, i) => v < 0 || v > (i % 2 == 0 ? photo.Width : photo.Height)).Any())
                return Results.Problem("The outline goes outside the photo.", statusCode: 400);

            var tag = photo.Tags.FirstOrDefault(t => t.PersonId == personId);
            if (tag is null) photo.Tags.Add(tag = new PhotoTag { PersonId = personId });
            tag.Polygon = polygon.Length == 0 ? null : string.Join(',', polygon);
            db.Audit(http.User.UserName(), $"Tagged person #{personId} on photo #{id}");
            await db.SaveChangesAsync();
            return Results.NoContent();
        }).RequireAuthorization(Permissions.TagAdd);

        g.MapDelete("/{id:int}/tags/{personId:int}", async (int id, int personId, HttpContext http, FamilyDbContext db) =>
        {
            var tag = await db.PhotoTags.FirstOrDefaultAsync(t => t.PhotoId == id && t.PersonId == personId);
            if (tag is null) return Results.NotFound();
            db.PhotoTags.Remove(tag);
            db.Audit(http.User.UserName(), $"Removed person #{personId} from photo #{id}");
            await db.SaveChangesAsync();
            return Results.NoContent();
        }).RequireAuthorization(Permissions.TagDelete);
    }

    /// <summary>Portraits of hidden people stay hidden; group photos are visible to every signed-in user.</summary>
    private static bool CanSee(Photo photo, FamilyGraph graph) =>
        photo.Kind == PhotoKind.Group || photo.Tags.Any(t => graph.Get(t.PersonId) is not null);

    private static int[]? ParsePolygon(string? s)
    {
        if (string.IsNullOrWhiteSpace(s)) return null;
        var parts = s.Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries);
        var values = new List<int>(parts.Length);
        foreach (var part in parts)
        {
            if (!double.TryParse(part, System.Globalization.CultureInfo.InvariantCulture, out var v)) return null;
            values.Add((int)Math.Round(v));
        }
        return values.Count >= 6 && values.Count % 2 == 0 ? values.ToArray() : null;
    }
}
