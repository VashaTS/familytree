using System.Globalization;
using FamilyTree.Api.Auth;
using FamilyTree.Api.Data;
using FamilyTree.Api.Photos;
using Microsoft.EntityFrameworkCore;

namespace FamilyTree.Api.Import;

public record ImportOptions(string DumpPath, string? PhotosDir, bool Replace, bool WithLogs);

/// <summary>Converts the old site's MySQL tables (ludzie, zdjecia, users, ...) into the new schema.</summary>
public sealed class LegacyImporter(FamilyDbContext db, PhotoStorage storage, TextWriter output)
{
    private readonly List<string> _warnings = [];

    public async Task<int> RunAsync(ImportOptions options)
    {
        var dump = MySqlDumpReader.Load(options.DumpPath);
        output.WriteLine($"Tables found: {string.Join(", ", dump.Tables.OrderBy(t => t))}");
        if (dump.Rows("ludzie").Count == 0)
        {
            output.WriteLine("No rows for table `ludzie` (people) in this file. Is it the right backup?");
            return 1;
        }

        if (await db.People.AnyAsync() || await db.Users.AnyAsync())
        {
            if (!options.Replace)
            {
                output.WriteLine("The database already has data. Run again with --replace to wipe it and import.");
                return 1;
            }
            await WipeAsync();
        }

        await using var tx = await db.Database.BeginTransactionAsync();
        // Parents may be inserted after their children; check foreign keys at commit instead.
        await db.Database.ExecuteSqlRawAsync("PRAGMA defer_foreign_keys = ON;");
        var people = ImportPeople(dump);
        await db.SaveChangesAsync();
        var marriages = ImportMarriages(dump, people);
        await db.SaveChangesAsync();
        var photos = await ImportPhotosAsync(dump, people, options.PhotosDir);
        var oldUsers = dump.Rows("users").Count;
        ImportSettings(dump);
        var messages = ImportMessages(dump);
        var logs = options.WithLogs ? ImportLogs(dump) : 0;
        db.Audit("import", $"Imported {people.Count} people from {Path.GetFileName(options.DumpPath)}");
        await db.SaveChangesAsync();
        await tx.CommitAsync();

        output.WriteLine($"Imported {people.Count} people, {marriages} marriages, {photos} photos, " +
                         $"{messages} messages{(options.WithLogs ? $", {logs} log entries" : "")}.");
        if (oldUsers > 0)
        {
            output.WriteLine($"Skipped {oldUsers} old user accounts: sign-in is now with Google. " +
                             "People appear on the Users admin page after their first sign-in.");
        }
        if (_warnings.Count > 0)
        {
            output.WriteLine($"{_warnings.Count} warning(s):");
            foreach (var w in _warnings.Take(200)) output.WriteLine("  - " + w);
            if (_warnings.Count > 200) output.WriteLine($"  ... and {_warnings.Count - 200} more");
        }
        return 0;
    }

    private async Task WipeAsync()
    {
        foreach (var photo in await db.Photos.AsNoTracking().ToListAsync()) storage.Delete(photo);
        db.PhotoTags.RemoveRange(db.PhotoTags);
        db.Photos.RemoveRange(db.Photos);
        db.Marriages.RemoveRange(db.Marriages);
        await db.SaveChangesAsync();
        await db.People.ExecuteUpdateAsync(s => s
            .SetProperty(p => p.FatherId, (int?)null).SetProperty(p => p.MotherId, (int?)null)
            .SetProperty(p => p.GodfatherId, (int?)null).SetProperty(p => p.GodmotherId, (int?)null));
        await db.People.ExecuteDeleteAsync();
        await db.Users.ExecuteDeleteAsync();
        await db.Settings.ExecuteDeleteAsync();
        await db.ContactMessages.ExecuteDeleteAsync();
        await db.AuditLog.ExecuteDeleteAsync();
    }

    private Dictionary<int, Person> ImportPeople(MySqlDumpReader dump)
    {
        var rows = dump.Rows("ludzie");
        var people = new Dictionary<int, Person>();
        foreach (var r in rows)
        {
            var id = Int(r, "id");
            if (id is null or <= 0) { _warnings.Add("A person row without an id was skipped."); continue; }
            var sex = Text(r, "sex")?.ToLowerInvariant();
            people[id.Value] = new Person
            {
                Id = id.Value,
                FirstName = Unknown(Text(r, "imie")),
                LastName = Unknown(Text(r, "nazwisko")),
                SurnameOverride = Text(r, "rnazw") is { } rn && !rn.Equals("no", StringComparison.OrdinalIgnoreCase) ? rn : null,
                BirthYear = Year(r, "ur"),
                DeathYear = Year(r, "zm"),
                Sex = sex == "k" ? Sex.Female : Sex.Male,
                Generation = Int(r, "pok") ?? 0,
                Address = Text(r, "adres") is { Length: > 1 } a ? a : null,
                Notes = Text(r, "uwagi"),
                IsVisible = Int(r, "visible") is not 0,
                LastEditedBy = Text(r, "lastedit"),
            };
            if (sex is not ("m" or "k")) _warnings.Add($"Person #{id} has sex \"{sex}\"; imported as male.");
        }

        // Second pass: links, now that every id is known.
        foreach (var r in rows)
        {
            if (Int(r, "id") is not int id || !people.TryGetValue(id, out var p)) continue;
            p.FatherId = Link(r, "rodzic1", people, id, "father");
            p.MotherId = Link(r, "rodzic2", people, id, "mother");
            p.GodfatherId = Link(r, "rch1", people, id, "godfather");
            p.GodmotherId = Link(r, "rch2", people, id, "godmother");
            if (p.FatherId is int f && people[f].Sex != Sex.Male) _warnings.Add($"Person #{id}: father #{f} is not male.");
            if (p.MotherId is int m && people[m].Sex != Sex.Female) _warnings.Add($"Person #{id}: mother #{m} is not female.");
            if (p.DeathYear < p.BirthYear) _warnings.Add($"Person #{id}: death year {p.DeathYear} is before birth year {p.BirthYear}.");
        }

        db.People.AddRange(people.Values);
        return people;
    }

    private int ImportMarriages(MySqlDumpReader dump, Dictionary<int, Person> people)
    {
        var seen = new HashSet<(int, int)>();
        foreach (var r in dump.Rows("ludzie"))
        {
            if (Int(r, "id") is not int id || !people.TryGetValue(id, out var husband) || husband.Sex != Sex.Male) continue;
            for (var n = 1; n <= 3; n++)
            {
                if (Int(r, $"zona{n}") is not (int wifeId and > 0)) continue;
                if (!people.TryGetValue(wifeId, out var wife))
                {
                    _warnings.Add($"Person #{id}: wife #{wifeId} does not exist.");
                    continue;
                }
                if (wife.Sex != Sex.Female) _warnings.Add($"Person #{id}: wife #{wifeId} is not female.");
                if (!seen.Add((id, wifeId))) continue;
                db.Marriages.Add(new Marriage
                {
                    HusbandId = id,
                    WifeId = wifeId,
                    Order = n,
                    // "0" and MySQL's zero date "0000-00-00" mean the date is unknown.
                    Note = Text(r, $"z{n}s") is { } note && note is not ("0" or "0000-00-00") ? note : null,
                });
            }
        }
        return seen.Count;
    }

    private async Task<int> ImportPhotosAsync(MySqlDumpReader dump, Dictionary<int, Person> people, string? photosDir)
    {
        var rows = dump.Rows("zdjecia");
        if (rows.Count == 0) return 0;
        if (photosDir is null || !Directory.Exists(photosDir))
        {
            _warnings.Add($"{rows.Count} photo rows were skipped: pass --photos <folder> pointing at the old gfx folder.");
            return 0;
        }

        var count = 0;
        foreach (var r in rows)
        {
            var path = Text(r, "path", decodeHtml: false);
            var oldId = Int(r, "id");
            if (string.IsNullOrEmpty(path)) continue;
            var source = Path.Combine(photosDir, Path.GetFileName(path));
            if (!File.Exists(source))
            {
                _warnings.Add($"Photo #{oldId}: file {Path.GetFileName(path)} not found.");
                continue;
            }

            var osoby = Text(r, "osoby", decodeHtml: false) ?? "";
            var isGroup = osoby.StartsWith("0,", StringComparison.Ordinal);
            var personIds = osoby.Split(',', StringSplitOptions.TrimEntries)
                .Select(s => int.TryParse(s, out var v) ? v : 0).ToList();

            PhotoStorage.StoredImage stored;
            try
            {
                stored = await storage.ImportFileAsync(source);
            }
            catch (Exception e) when (e is InvalidImageException or IOException)
            {
                _warnings.Add($"Photo #{oldId}: could not read {Path.GetFileName(path)} ({e.Message}).");
                continue;
            }
            // Old outlines were drawn on the file as stored; scale them if it was shrunk.
            var scale = stored.SourceWidth > 0 ? (double)stored.Width / stored.SourceWidth : 1;

            var photo = new Photo
            {
                // Keep old ids so links like index.php?zdjgru1,12 can be redirected.
                Id = oldId is > 0 ? oldId.Value : 0,
                FileName = stored.FileName,
                Width = stored.Width,
                Height = stored.Height,
                Kind = isGroup ? PhotoKind.Group : PhotoKind.Portrait,
                Year = Year(r, "rok"),
                Description = Text(r, "opis"),
                Category = isGroup ? Text(r, "cat") switch
                {
                    "s" => PhotoCategory.Weddings,
                    "l" => PhotoCategory.Anniversaries,
                    "k" => PhotoCategory.Communions,
                    _ => null,
                } : null,
                IsWedding = Int(r, "slub") == 1,
                IsCommunion = Int(r, "komunia") == 1,
                UploadedBy = "import",
                CreatedAt = DateTime.UtcNow,
            };

            if (isGroup)
            {
                // osoby = "0,a,b,c,0"; coords = "polyA:polyB:polyC" in the same order.
                var polygons = (Text(r, "coords", decodeHtml: false) ?? "").Split(':');
                var tagged = personIds.Skip(1).Take(Math.Max(personIds.Count - 2, 0)).ToList();
                for (var k = 0; k < tagged.Count; k++)
                {
                    var pid = tagged[k];
                    if (pid == 0 || photo.Tags.Any(t => t.PersonId == pid)) continue;
                    if (!people.ContainsKey(pid)) { _warnings.Add($"Group photo #{oldId}: person #{pid} does not exist."); continue; }
                    photo.Tags.Add(new PhotoTag { PersonId = pid, Polygon = ScalePolygon(k < polygons.Length ? polygons[k] : null, scale) });
                }
            }
            else if (personIds.FirstOrDefault() is var pid and > 0 && people.ContainsKey(pid))
            {
                photo.Tags.Add(new PhotoTag { PersonId = pid });
            }
            else
            {
                _warnings.Add($"Photo #{oldId}: person \"{osoby}\" does not exist; imported without a person.");
            }

            db.Photos.Add(photo);
            count++;
        }
        return count;
    }

    private static string? ScalePolygon(string? raw, double scale)
    {
        if (string.IsNullOrWhiteSpace(raw)) return null;
        var values = raw.Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries)
            .Select(v => double.TryParse(v, NumberStyles.Float, CultureInfo.InvariantCulture, out var d) ? d : double.NaN)
            .ToList();
        if (values.Count < 6 || values.Count % 2 != 0 || values.Any(double.IsNaN)) return null;
        return string.Join(',', values.Select(v => ((int)Math.Round(v * scale)).ToString(CultureInfo.InvariantCulture)));
    }

    private void ImportSettings(MySqlDumpReader dump)
    {
        var r = dump.Rows("settings").FirstOrDefault();
        if (r is null) return;
        db.Settings.Add(new SiteSettings
        {
            SiteName = Text(r, "site_name") ?? "Drzewo genealogiczne",
            Headline = Text(r, "main_opis", decodeHtml: false) ?? "",
            AboutHtml = Text(r, "about", decodeHtml: false) ?? "",
            AdminEmail = Text(r, "admin_mail"),
        });
    }

    private int ImportMessages(MySqlDumpReader dump)
    {
        var count = 0;
        foreach (var r in dump.Rows("opinie"))
        {
            if (Text(r, "tresc") is not { } text) continue;
            db.ContactMessages.Add(new ContactMessage { Time = Time(r, "time"), Message = text, IsRead = true });
            count++;
        }
        return count;
    }

    private int ImportLogs(MySqlDumpReader dump)
    {
        var count = 0;
        foreach (var r in dump.Rows("logs"))
        {
            var user = Text(r, "user") ?? "?";
            var action = Text(r, "action") ?? "";
            db.AuditLog.Add(new AuditEntry { Time = Time(r, "time"), Username = user, Action = action.Length > 500 ? action[..500] : action });
            count++;
        }
        return count;
    }

    // ----- Value helpers -----

    private static string? Text(Dictionary<string, string?> r, string col, bool decodeHtml = true) =>
        r.TryGetValue(col, out var v) ? TextRepair.Clean(v, decodeHtml) : null;

    private static int? Int(Dictionary<string, string?> r, string col) =>
        r.TryGetValue(col, out var v) && int.TryParse(v?.Trim(), NumberStyles.Integer, CultureInfo.InvariantCulture, out var i) ? i : null;

    /// <summary>The old site used 0 for "unknown year".</summary>
    private static int? Year(Dictionary<string, string?> r, string col) => Int(r, col) is int y and > 0 ? y : null;

    private static DateTime Time(Dictionary<string, string?> r, string col) =>
        r.TryGetValue(col, out var v) && DateTime.TryParse(v, CultureInfo.InvariantCulture, DateTimeStyles.AssumeLocal, out var t)
            ? t.ToUniversalTime()
            : DateTime.UtcNow;

    /// <summary>"???" meant unknown on the old site.</summary>
    private static string? Unknown(string? s) => s is null || s.Trim('?', ' ', '̣').Length == 0 ? null : s;

    private int? Link(Dictionary<string, string?> r, string col, Dictionary<int, Person> people, int id, string label)
    {
        if (Int(r, col) is not (int target and > 0)) return null;
        if (target == id) { _warnings.Add($"Person #{id} is their own {label}; link dropped."); return null; }
        if (!people.ContainsKey(target)) { _warnings.Add($"Person #{id}: {label} #{target} does not exist; link dropped."); return null; }
        return target;
    }
}
