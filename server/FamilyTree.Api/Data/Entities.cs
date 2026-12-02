namespace FamilyTree.Api.Data;

public enum Sex
{
    Male,
    Female,
}

public class Person
{
    public int Id { get; set; }

    /// <summary>Null when unknown (the old site stored "???").</summary>
    public string? FirstName { get; set; }

    /// <summary>Family (birth) surname. Null when unknown.</summary>
    public string? LastName { get; set; }

    /// <summary>
    /// Surname to show instead of the automatic one (father's surname, or the husband's for married women).
    /// Old column <c>rnazw</c>.
    /// </summary>
    public string? SurnameOverride { get; set; }

    public int? BirthYear { get; set; }
    public int? DeathYear { get; set; }
    public Sex Sex { get; set; }

    /// <summary>Generation number from the original paper notes (0 = black, 1 = violet, 2 = blue, ...).</summary>
    public int Generation { get; set; }

    public int? FatherId { get; set; }
    public int? MotherId { get; set; }
    public int? GodfatherId { get; set; }
    public int? GodmotherId { get; set; }

    public string? Address { get; set; }
    public string? Notes { get; set; }

    /// <summary>Hidden people are only shown to users with the ViewHidden permission.</summary>
    public bool IsVisible { get; set; } = true;

    public string? LastEditedBy { get; set; }
    public DateTime? UpdatedAt { get; set; }
}

public class Marriage
{
    public int Id { get; set; }
    public int HusbandId { get; set; }
    public int WifeId { get; set; }

    /// <summary>1 for the husband's first marriage, 2 for the second, ...</summary>
    public int Order { get; set; } = 1;

    /// <summary>Free text such as the wedding date (old columns z1s/z2s/z3s).</summary>
    public string? Note { get; set; }
}

public enum PhotoKind
{
    /// <summary>A photo of one person, shown on their page.</summary>
    Portrait,

    /// <summary>A photo of several people, with a tagged outline for each.</summary>
    Group,
}

public enum PhotoCategory
{
    Weddings,
    Anniversaries,
    Communions,
}

public class Photo
{
    public int Id { get; set; }

    /// <summary>File name inside the photos directory.</summary>
    public required string FileName { get; set; }

    public PhotoKind Kind { get; set; }
    public PhotoCategory? Category { get; set; }
    public int? Year { get; set; }
    public string? Description { get; set; }
    public bool IsWedding { get; set; }
    public bool IsCommunion { get; set; }
    public int Width { get; set; }
    public int Height { get; set; }
    public string? UploadedBy { get; set; }
    public DateTime CreatedAt { get; set; }

    public List<PhotoTag> Tags { get; set; } = [];
}

public class PhotoTag
{
    public int Id { get; set; }
    public int PhotoId { get; set; }
    public int PersonId { get; set; }

    /// <summary>Outline in image pixels as "x1,y1,x2,y2,...". Null for portraits.</summary>
    public string? Polygon { get; set; }
}

/// <summary>A Google account that has signed in. Without the "view" permission it is waiting for approval.</summary>
public class User
{
    public int Id { get; set; }

    /// <summary>Google's stable account id ("sub"); emails can change, this cannot.</summary>
    public required string GoogleId { get; set; }

    public required string Email { get; set; }

    /// <summary>Name from the Google profile, shown in the audit log and as "last edited by".</summary>
    public required string Name { get; set; }

    /// <summary>Comma-separated permission names, see <see cref="Auth.Permissions"/>.</summary>
    public string Permissions { get; set; } = "";

    /// <summary>Admin's note, e.g. "Kasia's husband".</summary>
    public string? Description { get; set; }

    /// <summary>Changes when permissions change, so other open sessions pick them up or end.</summary>
    public string SecurityStamp { get; set; } = Guid.NewGuid().ToString("N");

    public DateTime CreatedAt { get; set; }
    public DateTime? LastLoginAt { get; set; }
}

public class AuditEntry
{
    public int Id { get; set; }
    public DateTime Time { get; set; }
    public required string Username { get; set; }
    public required string Action { get; set; }
}

public class ContactMessage
{
    public int Id { get; set; }
    public DateTime Time { get; set; }
    public string? Name { get; set; }
    public string? Email { get; set; }
    public required string Message { get; set; }
    public bool IsRead { get; set; }
}

public class SiteSettings
{
    public int Id { get; set; } = 1;
    public string SiteName { get; set; } = "Drzewo genealogiczne";

    /// <summary>Line shown on the home page (old <c>main_opis</c>).</summary>
    public string Headline { get; set; } = "";

    /// <summary>Limited HTML for the About page; sanitised in the browser before display.</summary>
    public string AboutHtml { get; set; } = "";

    public string? AdminEmail { get; set; }
}
