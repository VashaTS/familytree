using FamilyTree.Api.Data;
using FamilyTree.Api.Domain;

namespace FamilyTree.Api.Endpoints;

public record PersonRef(
    int Id, string? FirstName, string? LastName, int? BirthYear, int? DeathYear, Sex Sex, bool IsVisible);

public record ParentName(int Id, string? FirstName, string FirstNameGenitive);

public record PersonSummary(
    PersonRef Person, ParentName? Father, ParentName? Mother, string? Address);

public record SpouseDto(PersonRef Person, string? Note, int Order);

public record PortraitDto(int Id, int? Year, bool IsWedding, bool IsCommunion);

public record GroupPhotoRef(int Id, int? Year, string? Description);

public record PersonFull(
    int Id, string? FirstName, string? LastName, string? DisplaySurname, string? SurnameOverride,
    int? BirthYear, int? DeathYear, Sex Sex, int Generation, string? Address, string? Notes,
    bool IsVisible, string? LastEditedBy, DateTime? UpdatedAt);

public record PersonDetail(
    PersonFull Person,
    PersonRef? Father, PersonRef? Mother, PersonRef? Godfather, PersonRef? Godmother,
    IReadOnlyList<SpouseDto> Spouses,
    IReadOnlyList<PersonRef> Children,
    IReadOnlyList<PersonRef> Godchildren,
    int GrandchildrenCount, int GreatGrandchildrenCount,
    IReadOnlyList<PortraitDto> Portraits,
    IReadOnlyList<GroupPhotoRef> GroupPhotos);

public record AncestorNode(PersonRef Person, int? PortraitId, AncestorNode? Father, AncestorNode? Mother);

public record DescendantNode(PersonRef Person, IReadOnlyList<PersonRef> Spouses, IReadOnlyList<DescendantNode> Children);

public static class Dto
{
    public static PersonRef Ref(FamilyGraph g, Person p) =>
        new(p.Id, p.FirstName, g.DisplaySurname(p), p.BirthYear, p.DeathYear, p.Sex, p.IsVisible);

    public static PersonRef? RefOrNull(FamilyGraph g, Person? p) => p is null ? null : Ref(g, p);

    public static ParentName? Parent(Person? p) =>
        p is null ? null : new(p.Id, p.FirstName, PolishGrammar.Genitive(p.FirstName, p.Sex));

    public static PersonSummary Summary(FamilyGraph g, Person p) =>
        new(Ref(g, p), Parent(g.Father(p)), Parent(g.Mother(p)), p.Address);

    public static PersonFull Full(FamilyGraph g, Person p) =>
        new(p.Id, p.FirstName, p.LastName, g.DisplaySurname(p), p.SurnameOverride, p.BirthYear, p.DeathYear,
            p.Sex, p.Generation, p.Address, p.Notes, p.IsVisible, p.LastEditedBy, p.UpdatedAt);
}
