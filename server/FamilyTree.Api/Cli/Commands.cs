using FamilyTree.Api.Auth;
using FamilyTree.Api.Data;
using FamilyTree.Api.Import;
using FamilyTree.Api.Photos;
using Microsoft.EntityFrameworkCore;

namespace FamilyTree.Api.Cli;

/// <summary>
/// Maintenance commands run from the terminal:
///   import --dump backup.sql [--photos ./gfx] [--replace] [--with-logs]
///   grant --email ADDRESS [--admin]   (approve someone who has signed in once; --admin gives everything)
/// </summary>
public static class Commands
{
    private static readonly string[] Names = ["import", "grant"];

    public static bool IsCommand(string arg) => Names.Contains(arg);

    public static string? Find(string[] args) => args.FirstOrDefault(IsCommand);

    public static async Task<int> RunAsync(IServiceProvider services, string command, string[] args)
    {
        using var scope = services.CreateScope();
        var sp = scope.ServiceProvider;
        try
        {
            return command switch
            {
                "import" => await ImportAsync(sp, args),
                "grant" => await GrantAsync(sp, args),
                _ => 1,
            };
        }
        catch (ArgumentException e)
        {
            Console.Error.WriteLine(e.Message);
            return 2;
        }
    }

    private static async Task<int> ImportAsync(IServiceProvider sp, string[] args)
    {
        var dump = Option(args, "--dump") ?? throw new ArgumentException("Usage: import --dump <backup.sql> [--photos <gfx folder>] [--replace] [--with-logs]");
        if (!File.Exists(dump)) throw new ArgumentException($"File not found: {dump}");
        var importer = new LegacyImporter(sp.GetRequiredService<FamilyDbContext>(), sp.GetRequiredService<PhotoStorage>(), Console.Out);
        return await importer.RunAsync(new ImportOptions(dump, Option(args, "--photos"), Flag(args, "--replace"), Flag(args, "--with-logs")));
    }

    private static async Task<int> GrantAsync(IServiceProvider sp, string[] args)
    {
        var email = Option(args, "--email") ?? throw new ArgumentException("Usage: grant --email <address> [--admin]");
        var db = sp.GetRequiredService<FamilyDbContext>();
        var user = await db.Users.FirstOrDefaultAsync(u => u.Email == email)
                   ?? throw new ArgumentException($"No account with {email} yet: that person must sign in with Google once first.");
        var perms = Flag(args, "--admin") ? Permissions.All : [Permissions.View];
        user.Permissions = Permissions.Format(Permissions.Parse(user.Permissions).Concat(perms));
        db.Audit("cli", $"Granted {string.Join(", ", perms)} to {email}");
        await db.SaveChangesAsync();
        Console.WriteLine($"{email} now has: {user.Permissions}");
        return 0;
    }

    private static string? Option(string[] args, string name)
    {
        var i = Array.IndexOf(args, name);
        return i >= 0 && i + 1 < args.Length ? args[i + 1] : null;
    }

    private static bool Flag(string[] args, string name) => args.Contains(name);
}
