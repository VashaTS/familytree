using Microsoft.EntityFrameworkCore;

namespace FamilyTree.Api.Data;

public class FamilyDbContext(DbContextOptions<FamilyDbContext> options) : DbContext(options)
{
    public DbSet<Person> People => Set<Person>();
    public DbSet<Marriage> Marriages => Set<Marriage>();
    public DbSet<Photo> Photos => Set<Photo>();
    public DbSet<PhotoTag> PhotoTags => Set<PhotoTag>();
    public DbSet<User> Users => Set<User>();
    public DbSet<AuditEntry> AuditLog => Set<AuditEntry>();
    public DbSet<ContactMessage> ContactMessages => Set<ContactMessage>();
    public DbSet<SiteSettings> Settings => Set<SiteSettings>();

    protected override void OnModelCreating(ModelBuilder b)
    {
        b.Entity<Person>(e =>
        {
            e.Property(p => p.Sex).HasConversion<string>().HasMaxLength(8);
            e.Property(p => p.FirstName).HasMaxLength(60);
            e.Property(p => p.LastName).HasMaxLength(80);
            e.Property(p => p.SurnameOverride).HasMaxLength(80);
            e.Property(p => p.Address).HasMaxLength(200);
            e.HasOne<Person>().WithMany().HasForeignKey(p => p.FatherId).OnDelete(DeleteBehavior.SetNull);
            e.HasOne<Person>().WithMany().HasForeignKey(p => p.MotherId).OnDelete(DeleteBehavior.SetNull);
            e.HasOne<Person>().WithMany().HasForeignKey(p => p.GodfatherId).OnDelete(DeleteBehavior.SetNull);
            e.HasOne<Person>().WithMany().HasForeignKey(p => p.GodmotherId).OnDelete(DeleteBehavior.SetNull);
            e.HasIndex(p => p.LastName);
            e.HasIndex(p => p.FirstName);
            e.HasIndex(p => p.BirthYear);
            e.HasIndex(p => p.DeathYear);
        });

        b.Entity<Marriage>(e =>
        {
            e.HasOne<Person>().WithMany().HasForeignKey(m => m.HusbandId).OnDelete(DeleteBehavior.Cascade);
            e.HasOne<Person>().WithMany().HasForeignKey(m => m.WifeId).OnDelete(DeleteBehavior.Cascade);
            e.HasIndex(m => new { m.HusbandId, m.WifeId }).IsUnique();
            e.Property(m => m.Note).HasMaxLength(60);
        });

        b.Entity<Photo>(e =>
        {
            e.Property(p => p.Kind).HasConversion<string>().HasMaxLength(16);
            e.Property(p => p.Category).HasConversion<string>().HasMaxLength(16);
            e.Property(p => p.FileName).HasMaxLength(200);
            e.HasMany(p => p.Tags).WithOne().HasForeignKey(t => t.PhotoId).OnDelete(DeleteBehavior.Cascade);
            e.HasIndex(p => p.Year);
        });

        b.Entity<PhotoTag>(e =>
        {
            e.HasOne<Person>().WithMany().HasForeignKey(t => t.PersonId).OnDelete(DeleteBehavior.Cascade);
            e.HasIndex(t => new { t.PhotoId, t.PersonId }).IsUnique();
        });

        b.Entity<User>(e =>
        {
            e.HasIndex(u => u.GoogleId).IsUnique();
            e.HasIndex(u => u.Email);
            e.Property(u => u.Email).HasMaxLength(320).UseCollation("NOCASE");
            e.Property(u => u.Name).HasMaxLength(120);
        });

        b.Entity<AuditEntry>().HasIndex(a => a.Time);
        b.Entity<ContactMessage>().HasIndex(m => m.Time);
    }
}
