using FamilyTree.Api.Data;
using Microsoft.EntityFrameworkCore;

namespace FamilyTree.Api.Auth;

/// <summary>Turns a verified Google identity into a site account.</summary>
public sealed class AccountService(FamilyDbContext db, IConfiguration config)
{
    public const string EmailVerifiedClaim = "email_verified";

    public sealed record ExternalIdentity(string GoogleId, string Email, bool EmailVerified, string? Name);

    /// <summary>
    /// Emails listed in Auth:AdminEmails get every permission on each sign-in, so the owner can never
    /// lock themselves out. Set it in user secrets or an environment variable, not in a committed file.
    /// </summary>
    public bool IsAdminEmail(string email) =>
        (config.GetSection("Auth:AdminEmails").Get<string[]>() ?? [])
            .Any(a => string.Equals(a.Trim(), email.Trim(), StringComparison.OrdinalIgnoreCase));

    /// <summary>
    /// Finds or creates the account. New accounts get no permissions: they can sign in but see only
    /// a "waiting for approval" page until an admin grants "view" on the Users page.
    /// Returns null when the identity cannot be trusted (unverified email).
    /// </summary>
    public async Task<User?> SignInAsync(ExternalIdentity identity)
    {
        if (string.IsNullOrWhiteSpace(identity.GoogleId) || string.IsNullOrWhiteSpace(identity.Email) || !identity.EmailVerified)
        {
            return null;
        }

        var email = identity.Email.Trim();
        var name = Limit(string.IsNullOrWhiteSpace(identity.Name) ? email.Split('@')[0] : identity.Name.Trim(), 120);
        var user = await db.Users.FirstOrDefaultAsync(u => u.GoogleId == identity.GoogleId);
        var isNew = user is null;
        if (user is null)
        {
            user = new User { GoogleId = identity.GoogleId, Email = email, Name = name, CreatedAt = DateTime.UtcNow };
            db.Users.Add(user);
        }
        user.Email = email;
        user.Name = name;
        user.LastLoginAt = DateTime.UtcNow;

        if (IsAdminEmail(email))
        {
            user.Permissions = Permissions.Format(Permissions.All);
        }

        db.Audit(user.Name, isNew
            ? (Permissions.Parse(user.Permissions).Contains(Permissions.View)
                ? $"First sign-in ({email}), admin"
                : $"First sign-in ({email}), waiting for approval")
            : "Signed in");
        await db.SaveChangesAsync();
        return user;
    }

    private static string Limit(string s, int max) => s.Length <= max ? s : s[..max];
}
