using System.Security.Claims;
using FamilyTree.Api.Data;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authentication.Cookies;
using Microsoft.AspNetCore.Authentication.Google;
using Microsoft.AspNetCore.Authorization;
using Microsoft.EntityFrameworkCore;

namespace FamilyTree.Api.Auth;

public static class AuthSetup
{
    public const string StampClaim = "stamp";

    /// <summary>Short-lived cookie that holds the Google identity between the callback and our own sign-in.</summary>
    public const string ExternalScheme = "External";

    public const string GoogleCallbackPath = "/api/auth/google/callback";

    public static bool GoogleConfigured(IConfiguration config) =>
        !string.IsNullOrWhiteSpace(config["Authentication:Google:ClientId"]) &&
        !string.IsNullOrWhiteSpace(config["Authentication:Google:ClientSecret"]);

    /// <summary>Local testing without Google: only in Development and only when Auth:DevSignIn is true.</summary>
    public static bool DevSignInEnabled(IConfiguration config, IWebHostEnvironment env) =>
        env.IsDevelopment() && config.GetValue<bool>("Auth:DevSignIn");

    public static IServiceCollection AddFamilyAuth(this IServiceCollection services, IConfiguration config, IWebHostEnvironment env)
    {
        services.AddScoped<AccountService>();
        var auth = services
            .AddAuthentication(CookieAuthenticationDefaults.AuthenticationScheme)
            .AddCookie(o =>
            {
                o.Cookie.Name = "ft_session";
                o.Cookie.HttpOnly = true;
                o.Cookie.SameSite = SameSiteMode.Strict;
                o.Cookie.SecurePolicy = env.IsDevelopment()
                    ? CookieSecurePolicy.SameAsRequest
                    : CookieSecurePolicy.Always;
                o.ExpireTimeSpan = TimeSpan.FromDays(30);
                o.SlidingExpiration = true;
                // An API answers with status codes rather than redirecting to a login page.
                o.Events.OnRedirectToLogin = ctx => { ctx.Response.StatusCode = 401; return Task.CompletedTask; };
                o.Events.OnRedirectToAccessDenied = ctx => { ctx.Response.StatusCode = 403; return Task.CompletedTask; };
                o.Events.OnValidatePrincipal = ValidateSessionAsync;
            })
            .AddCookie(ExternalScheme, o =>
            {
                o.Cookie.Name = "ft_external";
                o.Cookie.HttpOnly = true;
                // Lax: it must survive the top-level redirect back from Google.
                o.Cookie.SameSite = SameSiteMode.Lax;
                o.Cookie.SecurePolicy = env.IsDevelopment()
                    ? CookieSecurePolicy.SameAsRequest
                    : CookieSecurePolicy.Always;
                o.ExpireTimeSpan = TimeSpan.FromMinutes(10);
            });

        if (GoogleConfigured(config))
        {
            auth.AddGoogle(o =>
            {
                o.ClientId = config["Authentication:Google:ClientId"]!;
                o.ClientSecret = config["Authentication:Google:ClientSecret"]!;
                o.SignInScheme = ExternalScheme;
                o.CallbackPath = GoogleCallbackPath;
                o.Scope.Add("email");
                o.Scope.Add("profile");
                o.ClaimActions.MapJsonKey(AccountService.EmailVerifiedClaim, "email_verified");
                o.ClaimActions.MapJsonKey(AccountService.EmailVerifiedClaim, "verified_email");
                o.Events.OnRemoteFailure = ctx =>
                {
                    // Cancelled consent screen, expired state, etc.: back to the sign-in page with a message.
                    ctx.Response.Redirect("/login?error=google");
                    ctx.HandleResponse();
                    return Task.CompletedTask;
                };
            });
        }

        // Signed in AND approved. Every permission policy builds on this, so a pending
        // account cannot use, say, photo upload even if it somehow held that permission alone.
        var member = new AuthorizationPolicyBuilder(CookieAuthenticationDefaults.AuthenticationScheme)
            .RequireAuthenticatedUser()
            .RequireClaim(Permissions.ClaimType, Permissions.View)
            .Build();

        services.AddAuthorization(o =>
        {
            o.DefaultPolicy = member;
            o.FallbackPolicy = member;
            foreach (var perm in Permissions.All)
            {
                o.AddPolicy(perm, p => p.Combine(member).RequireClaim(Permissions.ClaimType, perm));
            }
        });
        return services;
    }

    public static ClaimsPrincipal CreatePrincipal(User user)
    {
        var claims = new List<Claim>
        {
            new(ClaimTypes.NameIdentifier, user.Id.ToString()),
            new(ClaimTypes.Name, user.Name),
            new(ClaimTypes.Email, user.Email),
            new(StampClaim, user.SecurityStamp),
        };
        claims.AddRange(Permissions.Parse(user.Permissions).Select(p => new Claim(Permissions.ClaimType, p)));
        return new ClaimsPrincipal(new ClaimsIdentity(claims, CookieAuthenticationDefaults.AuthenticationScheme));
    }

    /// <summary>
    /// Reloads the user on every request so that deleted users and permission changes take effect immediately.
    /// </summary>
    private static async Task ValidateSessionAsync(CookieValidatePrincipalContext ctx)
    {
        var id = ctx.Principal?.FindFirstValue(ClaimTypes.NameIdentifier);
        var stamp = ctx.Principal?.FindFirstValue(StampClaim);
        var db = ctx.HttpContext.RequestServices.GetRequiredService<FamilyDbContext>();
        var user = int.TryParse(id, out var userId)
            ? await db.Users.AsNoTracking().FirstOrDefaultAsync(u => u.Id == userId)
            : null;

        if (user is null || user.SecurityStamp != stamp)
        {
            ctx.RejectPrincipal();
            await ctx.HttpContext.SignOutAsync(CookieAuthenticationDefaults.AuthenticationScheme);
            return;
        }
        ctx.ReplacePrincipal(CreatePrincipal(user));
    }
}

public static class PrincipalExtensions
{
    public static bool Can(this ClaimsPrincipal user, string permission) =>
        user.HasClaim(Permissions.ClaimType, permission);

    public static bool CanViewHidden(this ClaimsPrincipal user) => user.Can(Permissions.ViewHidden);

    public static string UserName(this ClaimsPrincipal user) => user.Identity?.Name ?? "?";

    public static int UserId(this ClaimsPrincipal user) =>
        int.Parse(user.FindFirstValue(ClaimTypes.NameIdentifier) ?? "0");
}
