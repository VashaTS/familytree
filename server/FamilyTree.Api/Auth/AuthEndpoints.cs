using System.Security.Claims;
using FamilyTree.Api.Data;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authentication.Cookies;
using Microsoft.AspNetCore.Authentication.Google;

namespace FamilyTree.Api.Auth;

public static class AuthEndpoints
{
    public record MeResponse(
        bool Authenticated, bool Approved, string? Name, string? Email, string[] Permissions,
        bool GoogleEnabled, bool DevSignIn);

    public record DevLoginRequest(string Email, string? Name);

    public static void MapAuthEndpoints(this IEndpointRouteBuilder app, IConfiguration config, IWebHostEnvironment env)
    {
        var g = app.MapGroup("/api/auth").AllowAnonymous();
        var google = AuthSetup.GoogleConfigured(config);
        var dev = AuthSetup.DevSignInEnabled(config, env);

        g.MapGet("/me", (HttpContext http) =>
        {
            var u = http.User;
            if (u.Identity?.IsAuthenticated != true) return new MeResponse(false, false, null, null, [], google, dev);
            return new MeResponse(true, u.Can(Permissions.View), u.UserName(), u.FindFirstValue(ClaimTypes.Email),
                u.FindAll(Permissions.ClaimType).Select(c => c.Value).ToArray(), google, dev);
        });

        // Step 1: send the browser to Google.
        g.MapGet("/google", (string? returnUrl) =>
        {
            if (!google) return Results.Problem("Google sign-in is not configured on this server.", statusCode: 404);
            var props = new AuthenticationProperties
            {
                RedirectUri = "/api/auth/google/done?returnUrl=" + Uri.EscapeDataString(SafeReturnUrl(returnUrl)),
            };
            return Results.Challenge(props, [GoogleDefaults.AuthenticationScheme]);
        }).RequireRateLimiting("login");

        // Step 2: Google redirects to /api/auth/google/callback (handled by the middleware), which lands here.
        g.MapGet("/google/done", async (string? returnUrl, HttpContext http, AccountService accounts) =>
        {
            var external = await http.AuthenticateAsync(AuthSetup.ExternalScheme);
            await http.SignOutAsync(AuthSetup.ExternalScheme);
            if (!external.Succeeded || external.Principal is null) return Results.Redirect("/login?error=google");

            var p = external.Principal;
            var user = await accounts.SignInAsync(new AccountService.ExternalIdentity(
                p.FindFirstValue(ClaimTypes.NameIdentifier) ?? "",
                p.FindFirstValue(ClaimTypes.Email) ?? "",
                string.Equals(p.FindFirstValue(AccountService.EmailVerifiedClaim), "true", StringComparison.OrdinalIgnoreCase),
                p.FindFirstValue(ClaimTypes.Name)));
            if (user is null) return Results.Redirect("/login?error=unverified");

            await SignInAsync(http, user);
            return Results.Redirect(SafeReturnUrl(returnUrl));
        });

        g.MapPost("/logout", async (HttpContext http) =>
        {
            await http.SignOutAsync(CookieAuthenticationDefaults.AuthenticationScheme);
            return Results.NoContent();
        });

        if (dev)
        {
            // Development only: sign in as any email without Google, to try the site locally.
            g.MapPost("/dev-login", async (DevLoginRequest req, HttpContext http, AccountService accounts) =>
            {
                var email = (req.Email ?? "").Trim();
                if (!email.Contains('@')) return Results.Problem("Enter an email address.", statusCode: 400);
                var user = await accounts.SignInAsync(new AccountService.ExternalIdentity(
                    "dev:" + email.ToLowerInvariant(), email, true, req.Name));
                await SignInAsync(http, user!);
                return Results.NoContent();
            });
        }
    }

    private static Task SignInAsync(HttpContext http, User user) =>
        http.SignInAsync(CookieAuthenticationDefaults.AuthenticationScheme, AuthSetup.CreatePrincipal(user),
            new AuthenticationProperties { IsPersistent = true });

    /// <summary>Only local paths, so the sign-in flow cannot be used to redirect to another site.</summary>
    internal static string SafeReturnUrl(string? url) =>
        !string.IsNullOrEmpty(url) && url.StartsWith('/') && !url.StartsWith("//") && !url.StartsWith("/\\")
            && !url.StartsWith("/api/", StringComparison.OrdinalIgnoreCase)
            ? url
            : "/";
}
