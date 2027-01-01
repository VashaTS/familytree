using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using FamilyTree.Api.Data;
using FamilyTree.Api.Import;
using FamilyTree.Api.Photos;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace FamilyTree.Tests;

/// <summary>Starts the real API on a temporary data folder with the fictional sample backup imported.</summary>
public sealed class SampleSiteFixture : IAsyncLifetime
{
    public string DataDir { get; } = Path.Combine(Path.GetTempPath(), "familytree-tests-" + Guid.NewGuid().ToString("N"));
    public WebApplicationFactory<Program> Factory { get; private set; } = null!;
    public string ImportOutput { get; private set; } = "";
    public int ImportExitCode { get; private set; }

    public static string SamplePath(params string[] parts) =>
        Path.Combine([AppContext.BaseDirectory, "sample", .. parts]);

    public async ValueTask InitializeAsync()
    {
        Factory = new WebApplicationFactory<Program>().WithWebHostBuilder(b =>
        {
            b.UseSetting("Storage:DataDir", DataDir);
            b.UseSetting("RateLimits:LoginPerFiveMinutes", "1000");
            b.UseSetting("Auth:DevSignIn", "true");
            b.UseSetting("Auth:AdminEmails:0", OwnerEmail);
            // Make sure a developer's own Google keys (user secrets) are not used here.
            b.UseSetting("Authentication:Google:ClientId", "");
            b.UseEnvironment("Development");
        });

        using var scope = Factory.Services.CreateScope();
        var output = new StringWriter();
        var importer = new LegacyImporter(
            scope.ServiceProvider.GetRequiredService<FamilyDbContext>(),
            scope.ServiceProvider.GetRequiredService<PhotoStorage>(),
            output);
        ImportExitCode = await importer.RunAsync(new ImportOptions(
            SamplePath("legacy-sample.sql"), SamplePath("gfx"), Replace: false, WithLogs: true));
        ImportOutput = output.ToString();
    }

    public async ValueTask DisposeAsync()
    {
        await Factory.DisposeAsync();
        Microsoft.Data.Sqlite.SqliteConnection.ClearAllPools();
        try { Directory.Delete(DataDir, recursive: true); } catch (IOException) { /* best effort */ }
    }

    public const string OwnerEmail = "owner@example.com";

    /// <summary>Signs in through the development-only sign-in, which uses the same account logic as Google.</summary>
    public async Task<HttpClient> SignedInAsync(string email)
    {
        var client = Factory.CreateClient(new WebApplicationFactoryClientOptions { HandleCookies = true });
        client.DefaultRequestHeaders.Add("X-Requested-With", "fetch");
        var res = await client.PostAsJsonAsync("/api/auth/dev-login", new { email, name = email.Split('@')[0] });
        Assert.Equal(HttpStatusCode.NoContent, res.StatusCode);
        return client;
    }

    public Task<HttpClient> OwnerAsync() => SignedInAsync(OwnerEmail);

    /// <summary>Signs someone in, then has the owner grant them these permissions.</summary>
    public async Task<HttpClient> MemberAsync(string email, params string[] permissions)
    {
        var client = await SignedInAsync(email);
        var owner = await OwnerAsync();
        var users = await owner.GetFromJsonAsync<JsonElement>("/api/users");
        var id = users.EnumerateArray().Single(u => u.GetProperty("email").GetString() == email).GetProperty("id").GetInt32();
        var res = await owner.PutAsJsonAsync($"/api/users/{id}", new { permissions });
        Assert.Equal(HttpStatusCode.NoContent, res.StatusCode);
        return client;
    }
}

public class ImportAndApiTests(SampleSiteFixture site) : IClassFixture<SampleSiteFixture>
{
    private static async Task<JsonElement> Json(HttpResponseMessage res)
    {
        Assert.True(res.IsSuccessStatusCode, $"{(int)res.StatusCode}: {await res.Content.ReadAsStringAsync()}");
        return await res.Content.ReadFromJsonAsync<JsonElement>();
    }

    [Fact]
    public async Task Import_converts_people_marriages_and_photos()
    {
        Assert.Equal(0, site.ImportExitCode);
        Assert.Contains("Imported 23 people, 6 marriages, 6 photos, 1 messages, 2 log entries", site.ImportOutput);
        Assert.Contains("Skipped 3 old user accounts", site.ImportOutput);
        Assert.Contains("father #999 does not exist", site.ImportOutput);
        Assert.Contains("missing.jpg not found", site.ImportOutput);

        using var scope = site.Factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<FamilyDbContext>();
        var michal = await db.People.SingleAsync(p => p.Id == 9);
        Assert.Equal("Michał", michal.FirstName);
        Assert.Equal(7, michal.GodfatherId);
        Assert.Null((await db.People.SingleAsync(p => p.Id == 17)).FirstName);         // "???"
        Assert.Null((await db.People.SingleAsync(p => p.Id == 22)).FatherId);          // dangling link dropped
        Assert.Equal("Mówiono o nim \"Janek spod lipy\".", (await db.People.SingleAsync(p => p.Id == 5)).Notes);
        Assert.Equal("Nowak-Zielińska", (await db.People.SingleAsync(p => p.Id == 23)).SurnameOverride);
        Assert.False((await db.People.SingleAsync(p => p.Id == 16)).IsVisible);

        var jan = await db.Marriages.Where(m => m.HusbandId == 5).OrderBy(m => m.Order).ToListAsync();
        Assert.Equal([6, 12], jan.Select(m => m.WifeId));
        Assert.Equal("1946", jan[1].Note);

        var group = await db.Photos.Include(p => p.Tags).SingleAsync(p => p.Id == 5);
        Assert.Equal(PhotoKind.Group, group.Kind);
        Assert.Equal(PhotoCategory.Anniversaries, group.Category);
        Assert.Equal("Rodzina Nowaków przed domem", group.Description);
        Assert.Equal([5, 6, 9, 11], group.Tags.Select(t => t.PersonId).Order());
        Assert.Equal("100,200,300,200,300,750,100,750", group.Tags.Single(t => t.PersonId == 5).Polygon);
        Assert.True((await db.Photos.SingleAsync(p => p.Id == 2)).IsWedding);

        var settings = await db.Settings.SingleAsync();
        Assert.Equal("Famuła", settings.SiteName);
        Assert.Equal("Rodzina Nowaków i Wiśniewskich", settings.Headline);
    }

    [Fact]
    public async Task Anonymous_visitors_see_only_public_endpoints()
    {
        var client = site.Factory.CreateClient();
        Assert.Equal(HttpStatusCode.OK, (await client.GetAsync("/api/site")).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await client.GetAsync("/api/people/9")).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await client.GetAsync("/api/photos/5/image")).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await client.GetAsync("/api/stats")).StatusCode);
    }

    [Fact]
    public async Task State_changing_requests_need_the_csrf_header()
    {
        var client = site.Factory.CreateClient();
        var res = await client.PostAsJsonAsync("/api/auth/dev-login", new { email = SampleSiteFixture.OwnerEmail });
        Assert.Equal(HttpStatusCode.BadRequest, res.StatusCode);
    }

    [Fact]
    public async Task New_accounts_wait_for_approval()
    {
        var newcomer = await site.SignedInAsync("newcomer@example.com");
        var me = await Json(await newcomer.GetAsync("/api/auth/me"));
        Assert.True(me.GetProperty("authenticated").GetBoolean());
        Assert.False(me.GetProperty("approved").GetBoolean());
        Assert.Equal(HttpStatusCode.Forbidden, (await newcomer.GetAsync("/api/people/9")).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await newcomer.GetAsync("/api/users")).StatusCode);

        var owner = await site.OwnerAsync();
        var users = await Json(await owner.GetAsync("/api/users"));
        var entry = users.EnumerateArray().Single(u => u.GetProperty("email").GetString() == "newcomer@example.com");
        Assert.False(entry.GetProperty("approved").GetBoolean());
        Assert.False(users[0].GetProperty("approved").GetBoolean()); // waiting accounts are listed first

        var id = entry.GetProperty("id").GetInt32();
        Assert.Equal(HttpStatusCode.NoContent,
            (await owner.PutAsJsonAsync($"/api/users/{id}", new { permissions = new[] { "view" } })).StatusCode);
        // The same session sees the change on its next request.
        Assert.Equal(HttpStatusCode.OK, (await newcomer.GetAsync("/api/people/9")).StatusCode);
    }

    [Fact]
    public async Task The_owner_gets_everything_and_cannot_be_demoted()
    {
        var owner = await site.OwnerAsync();
        var me = await Json(await owner.GetAsync("/api/auth/me"));
        Assert.True(me.GetProperty("approved").GetBoolean());
        Assert.Contains(me.GetProperty("permissions").EnumerateArray(), p => p.GetString() == "manageUsers");

        var users = await Json(await owner.GetAsync("/api/users"));
        var id = users.EnumerateArray().Single(u => u.GetProperty("email").GetString() == SampleSiteFixture.OwnerEmail)
            .GetProperty("id").GetInt32();
        var res = await owner.PutAsJsonAsync($"/api/users/{id}", new { permissions = new[] { "view" } });
        Assert.Equal(HttpStatusCode.BadRequest, res.StatusCode);
    }

    [Fact]
    public async Task Google_sign_in_is_off_without_keys()
    {
        var client = site.Factory.CreateClient(new WebApplicationFactoryClientOptions { AllowAutoRedirect = false });
        Assert.Equal(HttpStatusCode.NotFound, (await client.GetAsync("/api/auth/google")).StatusCode);
        var me = await Json(await client.GetAsync("/api/auth/me"));
        Assert.False(me.GetProperty("googleEnabled").GetBoolean());
    }

    [Fact]
    public async Task Hidden_people_are_hidden_from_viewers_without_permission()
    {
        var viewer = await site.MemberAsync("viewer1@example.com", "view");
        Assert.Equal(HttpStatusCode.NotFound, (await viewer.GetAsync("/api/people/16")).StatusCode);
        var michal = await Json(await viewer.GetAsync("/api/people/9"));
        Assert.DoesNotContain(michal.GetProperty("children").EnumerateArray(), c => c.GetProperty("id").GetInt32() == 16);

        var admin = await site.OwnerAsync();
        var anna = await Json(await admin.GetAsync("/api/people/16"));
        Assert.False(anna.GetProperty("person").GetProperty("isVisible").GetBoolean());
    }

    [Fact]
    public async Task Person_page_data_includes_family_and_photos()
    {
        var client = await site.OwnerAsync();
        var jan = await Json(await client.GetAsync("/api/people/5"));
        Assert.Equal("Jan", jan.GetProperty("person").GetProperty("firstName").GetString());
        Assert.Equal(2, jan.GetProperty("spouses").GetArrayLength());
        Assert.Equal(3, jan.GetProperty("children").GetArrayLength()); // Michał, Krystyna, Paweł
        Assert.Equal(1, jan.GetProperty("portraits").GetArrayLength());
        Assert.Equal(1, jan.GetProperty("groupPhotos").GetArrayLength());

        var helena = await Json(await client.GetAsync("/api/people/6"));
        Assert.Equal("Nowak (Wiśniewska)", helena.GetProperty("person").GetProperty("displaySurname").GetString());
    }

    [Fact]
    public async Task Relationship_and_search_work()
    {
        var client = await site.OwnerAsync();
        var rel = await Json(await client.GetAsync("/api/relationship?from=15&to=7"));
        Assert.True(rel.GetProperty("found").GetBoolean());
        Assert.Equal("Antoni to brat dziadka Piotra", rel.GetProperty("sentencePl").GetString());

        var found = await Json(await client.GetAsync("/api/people/search?q=michal now"));
        Assert.Contains(found.EnumerateArray(), s => s.GetProperty("person").GetProperty("id").GetInt32() == 9);
    }

    [Fact]
    public async Task Photos_are_served_and_resized()
    {
        var client = await site.OwnerAsync();
        var full = await client.GetAsync("/api/photos/5/image?size=full");
        Assert.Equal("image/jpeg", full.Content.Headers.ContentType?.MediaType);
        var thumb = await client.GetByteArrayAsync("/api/photos/5/image?size=thumb");
        using var image = SkiaSharp.SKBitmap.Decode(thumb);
        Assert.Equal(400, image.Width);
    }

    [Fact]
    public async Task Viewers_cannot_edit_and_editors_can()
    {
        var viewer = await site.MemberAsync("viewer2@example.com", "view");
        var forbidden = await viewer.PostAsJsonAsync("/api/people", new { firstName = "X", sex = "male", isVisible = true });
        Assert.Equal(HttpStatusCode.Forbidden, forbidden.StatusCode);

        var editor = await site.OwnerAsync();
        var created = await Json(await editor.PostAsJsonAsync("/api/people", new
        {
            firstName = "Zuzanna", lastName = "Nowak", birthYear = 2015, sex = "female", generation = 5,
            fatherId = 20, isVisible = true,
        }));
        var id = created.GetProperty("id").GetInt32();
        var tomasz = await Json(await editor.GetAsync("/api/people/20"));
        Assert.Contains(tomasz.GetProperty("children").EnumerateArray(), c => c.GetProperty("id").GetInt32() == id);

        // A child cannot be older than the parent.
        var bad = await editor.PutAsJsonAsync($"/api/people/{id}", new
        {
            firstName = "Zuzanna", lastName = "Nowak", birthYear = 1950, sex = "female", generation = 5, fatherId = 20, isVisible = true,
        });
        Assert.Equal(HttpStatusCode.BadRequest, bad.StatusCode);
    }

    [Fact]
    public async Task Missing_wedding_dates_are_listed_and_can_be_filled()
    {
        var viewer = await site.MemberAsync("viewer3@example.com", "view");
        Assert.Equal(HttpStatusCode.Forbidden, (await viewer.GetAsync("/api/marriages/undated")).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await viewer.PutAsJsonAsync("/api/marriages/3/4", new { note = "1901" })).StatusCode);

        // Editing people is enough; no administrator rights needed.
        var editor = await site.MemberAsync("editor3@example.com", "view", "personEdit");
        async Task<JsonElement[]> Undated() =>
            (await Json(await editor.GetAsync("/api/marriages/undated"))).EnumerateArray().ToArray();
        static (int, int) Couple(JsonElement m) =>
            (m.GetProperty("husband").GetProperty("id").GetInt32(), m.GetProperty("wife").GetProperty("id").GetInt32());

        var before = await Undated();
        var row = before.Single(m => Couple(m) == (3, 4));                       // "0000-00-00" in the dump
        Assert.Equal(1906, row.GetProperty("firstChildYear").GetInt32());        // son Franciszek
        Assert.DoesNotContain(before, m => Couple(m) == (5, 6));                 // already has "1929"

        Assert.Equal(HttpStatusCode.BadRequest, (await editor.PutAsJsonAsync("/api/marriages/3/4", new { note = "  " })).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await editor.PutAsJsonAsync("/api/marriages/3/2", new { note = "1901" })).StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, (await editor.PutAsJsonAsync("/api/marriages/3/4", new { note = " 1901-05-12 " })).StatusCode);

        Assert.DoesNotContain(await Undated(), m => Couple(m) == (3, 4));
        var husband = await Json(await editor.GetAsync("/api/people/3"));
        Assert.Equal("1901-05-12", husband.GetProperty("spouses")[0].GetProperty("note").GetString());
    }

    [Fact]
    public async Task Old_links_redirect()
    {
        var client = site.Factory.CreateClient(new WebApplicationFactoryClientOptions { AllowAutoRedirect = false });
        var res = await client.GetAsync("/index.php?pokaz,one,9");
        Assert.Equal(HttpStatusCode.MovedPermanently, res.StatusCode);
        Assert.Equal("/people/9", res.Headers.Location?.ToString());
    }
}
