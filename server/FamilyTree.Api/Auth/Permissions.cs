namespace FamilyTree.Api.Auth;

public static class Permissions
{
    /// <summary>Approved family member: can see the site. New accounts start without it.</summary>
    public const string View = "view";

    public const string ViewHidden = "viewHidden";
    public const string PersonAdd = "personAdd";
    public const string PersonEdit = "personEdit";
    public const string PersonDelete = "personDelete";
    public const string PhotoAdd = "photoAdd";
    public const string PhotoEdit = "photoEdit";
    public const string PhotoDelete = "photoDelete";
    public const string TagAdd = "tagAdd";
    public const string TagDelete = "tagDelete";
    public const string ManageUsers = "manageUsers";

    /// <summary>Settings, messages, audit log and the data-quality report.</summary>
    public const string ManageSite = "manageSite";

    public const string ClaimType = "perm";

    public static readonly string[] All =
    [
        View, ViewHidden, PersonAdd, PersonEdit, PersonDelete,
        PhotoAdd, PhotoEdit, PhotoDelete, TagAdd, TagDelete,
        ManageUsers, ManageSite,
    ];

    public static string[] Parse(string? csv) =>
        (csv ?? "").Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries)
            .Where(p => All.Contains(p))
            .Distinct()
            .ToArray();

    public static string Format(IEnumerable<string> permissions) =>
        string.Join(',', permissions.Where(p => All.Contains(p)).Distinct());
}
