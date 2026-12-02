namespace FamilyTree.Api.Data;

public static class AuditExtensions
{
    /// <summary>Adds an audit entry; it is written with the caller's next SaveChanges.</summary>
    public static void Audit(this FamilyDbContext db, string username, string action) =>
        db.AuditLog.Add(new AuditEntry
        {
            Time = DateTime.UtcNow,
            Username = username,
            Action = action.Length > 500 ? action[..500] : action,
        });
}
