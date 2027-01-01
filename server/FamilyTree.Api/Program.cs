using System.Text.Json;
using System.Text.Json.Serialization;
using System.Threading.RateLimiting;
using FamilyTree.Api.Auth;
using FamilyTree.Api.Cli;
using FamilyTree.Api.Data;
using FamilyTree.Api.Domain;
using FamilyTree.Api.Endpoints;
using FamilyTree.Api.Photos;
using Microsoft.AspNetCore.Http.Features;
using Microsoft.AspNetCore.HttpOverrides;
using Microsoft.EntityFrameworkCore;

var builder = WebApplication.CreateBuilder(args.Where(a => !Commands.IsCommand(a)).ToArray());

var dataDir = DataPaths.DataDir(builder.Configuration);
builder.Services.AddDbContext<FamilyDbContext>(o =>
    o.UseSqlite(builder.Configuration.GetConnectionString("Family")
                ?? $"Data Source={Path.Combine(dataDir, "familytree.db")}"));

builder.Services.AddSingleton<FamilyGraphProvider>();
builder.Services.AddSingleton<PhotoStorage>();
// Everything needs a signed-in, approved user unless an endpoint says AllowAnonymous.
builder.Services.AddFamilyAuth(builder.Configuration, builder.Environment);
builder.Services.AddProblemDetails();

builder.Services.ConfigureHttpJsonOptions(o =>
{
    o.SerializerOptions.PropertyNamingPolicy = JsonNamingPolicy.CamelCase;
    o.SerializerOptions.Converters.Add(new JsonStringEnumConverter(JsonNamingPolicy.CamelCase));
});

var loginLimit = builder.Configuration.GetValue("RateLimits:LoginPerFiveMinutes", 10);
builder.Services.AddRateLimiter(o =>
{
    o.RejectionStatusCode = StatusCodes.Status429TooManyRequests;
    o.AddPolicy("login", ctx => RateLimitPartition.GetFixedWindowLimiter(
        ctx.Connection.RemoteIpAddress?.ToString() ?? "unknown",
        _ => new FixedWindowRateLimiterOptions { PermitLimit = loginLimit, Window = TimeSpan.FromMinutes(5) }));
    o.AddPolicy("contact", ctx => RateLimitPartition.GetFixedWindowLimiter(
        ctx.Connection.RemoteIpAddress?.ToString() ?? "unknown",
        _ => new FixedWindowRateLimiterOptions { PermitLimit = 5, Window = TimeSpan.FromHours(1) }));
});

builder.Services.Configure<FormOptions>(o => o.MultipartBodyLengthLimit = PhotoStorage.MaxUploadBytes + 1024 * 1024);
builder.WebHost.ConfigureKestrel(o => o.Limits.MaxRequestBodySize = PhotoStorage.MaxUploadBytes + 1024 * 1024);

builder.Services.Configure<ForwardedHeadersOptions>(o =>
{
    o.ForwardedHeaders = ForwardedHeaders.XForwardedFor | ForwardedHeaders.XForwardedProto;
    // Behind a reverse proxy (Caddy, nginx, a PaaS router) set Proxy:TrustAll=true.
    if (builder.Configuration.GetValue<bool>("Proxy:TrustAll"))
    {
        o.KnownIPNetworks.Clear();
        o.KnownProxies.Clear();
    }
});

var app = builder.Build();

using (var scope = app.Services.CreateScope())
{
    await scope.ServiceProvider.GetRequiredService<FamilyDbContext>().Database.MigrateAsync();
}

// Command-line tools: import, grant.
if (Commands.Find(args) is { } command)
{
    return await Commands.RunAsync(app.Services, command, args);
}

app.UseForwardedHeaders();
if (!app.Environment.IsDevelopment())
{
    app.UseExceptionHandler();
    app.UseHsts();
}

app.Use(async (ctx, next) =>
{
    var h = ctx.Response.Headers;
    h.XContentTypeOptions = "nosniff";
    h["Referrer-Policy"] = "same-origin";
    h.XFrameOptions = "DENY";
    h.ContentSecurityPolicy = "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; " +
                              "script-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'";

    // Cross-site request forgery guard: state-changing API calls must come from our own scripts.
    // Browsers do not let other sites add custom headers without a CORS preflight, which we never allow.
    if (ctx.Request.Path.StartsWithSegments("/api") &&
        !HttpMethods.IsGet(ctx.Request.Method) && !HttpMethods.IsHead(ctx.Request.Method) &&
        ctx.Request.Headers["X-Requested-With"] != "fetch")
    {
        ctx.Response.StatusCode = StatusCodes.Status400BadRequest;
        return;
    }
    await next();
});

app.UseDefaultFiles();
app.UseStaticFiles();
app.UseAuthentication();
app.UseAuthorization();
app.UseRateLimiter();

app.MapAuthEndpoints(app.Configuration, app.Environment);
app.MapPeopleEndpoints();
app.MapMarriageEndpoints();
app.MapPhotoEndpoints();
app.MapInsightEndpoints();
app.MapSiteEndpoints();

// Unknown /api paths are 404s; everything else is a page of the React app.
app.Map("/api/{**rest}", () => Results.NotFound()).AllowAnonymous();
app.MapFallbackToFile("index.html").AllowAnonymous();

// Old links like index.php?pokaz,one,78 keep working.
app.MapGet("/index.php", (HttpContext ctx) =>
{
    var parts = ctx.Request.QueryString.Value?.TrimStart('?').Split(',') ?? [];
    var target = parts switch
    {
        ["pokaz", "one", var id, ..] when int.TryParse(id, out _) => $"/people/{id}",
        ["tree", var id, ..] when int.TryParse(id, out _) => $"/people/{id}/ancestors",
        ["rocznik", var y, ..] when int.TryParse(y, out _) => $"/years/{y}",
        ["zdjgru1", var id, ..] when int.TryParse(id, out _) => $"/photos/{id}",
        _ => "/",
    };
    return Results.Redirect(target, permanent: true);
}).AllowAnonymous();

app.Run();
return 0;

public partial class Program;
