using FamilyTree.Api.Auth;
using FamilyTree.Api.Data;
using FamilyTree.Api.Domain;
using Microsoft.EntityFrameworkCore;

namespace FamilyTree.Api.Endpoints;

/// <summary>Site settings, the contact form, and admin pages (users, audit log, messages).</summary>
public static class SiteEndpoints
{
    public record SettingsInput(string SiteName, string? Headline, string? AboutHtml, string? AdminEmail);
    public record ContactInput(string? Name, string? Email, string? Message, string? Website);
    public record UserInput(string[]? Permissions, string? Description);

    public static void MapSiteEndpoints(this IEndpointRouteBuilder app)
    {
        // ----- Public -----
        app.MapGet("/api/site", async (HttpContext http, FamilyDbContext db, FamilyGraphProvider graphs) =>
        {
            var s = await db.Settings.AsNoTracking().FirstOrDefaultAsync() ?? new SiteSettings();
            var all = await graphs.GetAsync(includeHidden: true);
            var visibleCount = all.People.Count(p => p.IsVisible);
            return Results.Ok(new
            {
                s.SiteName,
                s.Headline,
                s.AboutHtml,
                PeopleCount = all.Count,
                HiddenCount = http.User.CanViewHidden() ? all.Count - visibleCount : (int?)null,
                PhotoCount = await db.Photos.CountAsync(),
                EarliestYear = all.People.Where(p => p.IsVisible || http.User.CanViewHidden())
                    .Min(p => p.BirthYear),
            });
        }).AllowAnonymous();

        app.MapPost("/api/contact", async (ContactInput input, FamilyDbContext db) =>
        {
            // "Website" is a hidden field: people leave it empty, spam bots fill it in.
            if (!string.IsNullOrEmpty(input.Website)) return Results.NoContent();
            var message = input.Message?.Trim() ?? "";
            if (message.Length is < 2 or > 5000) return Results.Problem("Please write a message (up to 5000 characters).", statusCode: 400);
            db.ContactMessages.Add(new ContactMessage
            {
                Time = DateTime.UtcNow,
                Name = Limit(input.Name, 100),
                Email = Limit(input.Email, 200),
                Message = message,
            });
            await db.SaveChangesAsync();
            return Results.NoContent();
        }).AllowAnonymous().RequireRateLimiting("contact");

        // ----- Settings -----
        app.MapPut("/api/site", async (SettingsInput input, HttpContext http, FamilyDbContext db) =>
        {
            if (string.IsNullOrWhiteSpace(input.SiteName) || input.SiteName.Length > 80)
                return Results.Problem("The site name must be 1–80 characters.", statusCode: 400);
            var s = await db.Settings.FirstOrDefaultAsync();
            if (s is null) db.Settings.Add(s = new SiteSettings());
            s.SiteName = input.SiteName.Trim();
            s.Headline = input.Headline?.Trim() ?? "";
            s.AboutHtml = input.AboutHtml ?? "";
            if (input.AdminEmail is not null) s.AdminEmail = Limit(input.AdminEmail, 200);
            db.Audit(http.User.UserName(), "Changed site settings");
            await db.SaveChangesAsync();
            return Results.NoContent();
        }).RequireAuthorization(Permissions.ManageSite);

        // ----- Messages -----
        app.MapGet("/api/messages", async (FamilyDbContext db) =>
            await db.ContactMessages.AsNoTracking().OrderByDescending(m => m.Time).Take(500).ToListAsync())
            .RequireAuthorization(Permissions.ManageSite);

        app.MapPost("/api/messages/{id:int}/read", async (int id, FamilyDbContext db) =>
        {
            var m = await db.ContactMessages.FindAsync(id);
            if (m is null) return Results.NotFound();
            m.IsRead = true;
            await db.SaveChangesAsync();
            return Results.NoContent();
        }).RequireAuthorization(Permissions.ManageSite);

        app.MapDelete("/api/messages/{id:int}", async (int id, FamilyDbContext db) =>
        {
            var m = await db.ContactMessages.FindAsync(id);
            if (m is null) return Results.NotFound();
            db.ContactMessages.Remove(m);
            await db.SaveChangesAsync();
            return Results.NoContent();
        }).RequireAuthorization(Permissions.ManageSite);

        // ----- Audit log -----
        app.MapGet("/api/audit", async (string? user, int? page, FamilyDbContext db) =>
        {
            const int pageSize = 100;
            var query = db.AuditLog.AsNoTracking();
            if (!string.IsNullOrWhiteSpace(user)) query = query.Where(a => a.Username == user);
            var total = await query.CountAsync();
            var p = Math.Max(page ?? 1, 1);
            var items = await query.OrderByDescending(a => a.Time).ThenByDescending(a => a.Id)
                .Skip((p - 1) * pageSize).Take(pageSize).ToListAsync();
            var users = await db.AuditLog.Select(a => a.Username).Distinct().OrderBy(u => u).ToListAsync();
            return Results.Ok(new { Total = total, Page = p, PageSize = pageSize, Items = items, Users = users });
        }).RequireAuthorization(Permissions.ManageSite);

        // ----- Users -----
        var users = app.MapGroup("/api/users").RequireAuthorization(Permissions.ManageUsers);

        // Waiting-for-approval accounts first, then by name.
        users.MapGet("/", async (FamilyDbContext db) =>
            (await db.Users.AsNoTracking().ToListAsync())
                .Select(u => new
                {
                    u.Id, u.Email, u.Name, u.Description, u.CreatedAt, u.LastLoginAt,
                    Permissions = Permissions.Parse(u.Permissions),
                    Approved = Permissions.Parse(u.Permissions).Contains(Permissions.View),
                })
                .OrderBy(u => u.Approved).ThenBy(u => u.Name, StringComparer.CurrentCultureIgnoreCase));

        users.MapPut("/{id:int}", async (int id, UserInput input, HttpContext http, FamilyDbContext db, AccountService accounts) =>
        {
            var user = await db.Users.FindAsync(id);
            if (user is null) return Results.NotFound();

            var newPermissions = Permissions.Parse(Permissions.Format(input.Permissions ?? []));
            if (id == http.User.UserId() &&
                (!newPermissions.Contains(Permissions.ManageUsers) || !newPermissions.Contains(Permissions.View)))
                return Results.Problem("You cannot remove your own access or user management.", statusCode: 400);
            if (accounts.IsAdminEmail(user.Email) && newPermissions.Length < Permissions.All.Length)
                return Results.Problem("This account is an owner (Auth:AdminEmails) and always has every permission.", statusCode: 400);

            var before = Permissions.Parse(user.Permissions);
            user.Permissions = Permissions.Format(newPermissions);
            user.Description = Limit(input.Description, 200);
            var added = newPermissions.Except(before).ToArray();
            var removed = before.Except(newPermissions).ToArray();
            db.Audit(http.User.UserName(), $"Changed permissions of {user.Email}" +
                (added.Length > 0 ? $"; added {string.Join(", ", added)}" : "") +
                (removed.Length > 0 ? $"; removed {string.Join(", ", removed)}" : ""));
            await db.SaveChangesAsync();
            return Results.NoContent();
        });

        // Removes the account. The person can sign in again later, and will be waiting for approval.
        users.MapDelete("/{id:int}", async (int id, HttpContext http, FamilyDbContext db, AccountService accounts) =>
        {
            if (id == http.User.UserId()) return Results.Problem("You cannot delete yourself.", statusCode: 400);
            var user = await db.Users.FindAsync(id);
            if (user is null) return Results.NotFound();
            if (accounts.IsAdminEmail(user.Email))
                return Results.Problem("This account is an owner (Auth:AdminEmails) and cannot be deleted here.", statusCode: 400);
            db.Users.Remove(user);
            db.Audit(http.User.UserName(), $"Deleted account {user.Email}");
            await db.SaveChangesAsync();
            return Results.NoContent();
        });
    }

    private static string? Limit(string? s, int max)
    {
        if (string.IsNullOrWhiteSpace(s)) return null;
        s = s.Trim();
        return s.Length <= max ? s : s[..max];
    }
}
