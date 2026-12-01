using FamilyTree.Api.Auth;
using FamilyTree.Api.Data;
using FamilyTree.Api.Domain;
using FamilyTree.Api.Import;

namespace FamilyTree.Tests;

public class MySqlDumpReaderTests
{
    [Fact]
    public void Reads_rows_using_create_table_columns_and_explicit_column_lists()
    {
        var sql = """
            -- comment; with semicolon
            CREATE TABLE `t` (`id` int(11) NOT NULL, `name` varchar(20), PRIMARY KEY (`id`), KEY `x` (`name`));
            /*!40000 ALTER TABLE `t` DISABLE KEYS */;
            INSERT INTO `t` VALUES (1,'O\'Brien; \"x\"'),(2,NULL),(3,'a''b\\c\nd');
            INSERT INTO t (name, id) VALUES ('swapped', 4);
            """;
        var rows = MySqlDumpReader.Parse(sql).Rows("t");

        Assert.Equal(4, rows.Count);
        Assert.Equal("O'Brien; \"x\"", rows[0]["name"]);
        Assert.Null(rows[1]["name"]);
        Assert.Equal("a'b\\c\nd", rows[2]["name"]);
        Assert.Equal("4", rows[3]["id"]);
        Assert.Equal("swapped", rows[3]["name"]);
    }

    [Fact]
    public void Falls_back_to_windows_1250_for_non_utf8_files()
    {
        System.Text.Encoding.RegisterProvider(System.Text.CodePagesEncodingProvider.Instance);
        var bytes = System.Text.Encoding.GetEncoding(1250).GetBytes("Żółć");
        Assert.Equal("Żółć", MySqlDumpReader.DecodeFile(bytes));
    }
}

public class TextRepairTests
{
    [Theory]
    [InlineData("MichaÅ‚", "Michał")]
    [InlineData("JÃ³zef", "Józef")]
    [InlineData("WiÅ›niewska", "Wiśniewska")]
    [InlineData("Å\u0081ukasz", "Łukasz")]          // Ł goes through one of the bytes Windows-1252 leaves undefined
    [InlineData("Ä†wik", "Ćwik")]
    [InlineData("Mówiono &quot;Janek&quot;", "Mówiono \"Janek\"")]
    [InlineData("Za³uski", "Załuski")]              // ISO-8859-2 bytes read as Latin-1
    [InlineData("Jürgen Ängström", "Jürgen Ängström")] // genuine non-Polish letters stay
    [InlineData("Zofia", "Zofia")]
    public void Repairs_common_damage(string input, string expected) =>
        Assert.Equal(expected, TextRepair.Clean(input));

    [Fact]
    public void Empty_becomes_null() => Assert.Null(TextRepair.Clean("   "));
}

public class SignInTests
{
    [Theory]
    [InlineData("/people/9", "/people/9")]
    [InlineData(null, "/")]
    [InlineData("", "/")]
    [InlineData("https://evil.example/", "/")]
    [InlineData("//evil.example/", "/")]
    [InlineData("/\\evil.example/", "/")]
    [InlineData("/api/auth/logout", "/")]
    public void Return_urls_stay_on_this_site(string? input, string expected) =>
        Assert.Equal(expected, FamilyTree.Api.Auth.AuthEndpoints.SafeReturnUrl(input));
}

public class PolishGrammarTests
{
    [Theory]
    [InlineData("Jan", Sex.Male, "Jana")]
    [InlineData("Paweł", Sex.Male, "Pawła")]
    [InlineData("Michał", Sex.Male, "Michała")]
    [InlineData("Antoni", Sex.Male, "Antoniego")]
    [InlineData("Jerzy", Sex.Male, "Jerzego")]
    [InlineData("Marek", Sex.Male, "Marka")]
    [InlineData("Kacper", Sex.Male, "Kacpra")]
    [InlineData("Kuba", Sex.Male, "Kuby")]
    [InlineData("Stanisław", Sex.Male, "Stanisława")]
    [InlineData("Maria", Sex.Female, "Marii")]
    [InlineData("Anna", Sex.Female, "Anny")]
    [InlineData("Jadwiga", Sex.Female, "Jadwigi")]
    [InlineData("Alicja", Sex.Female, "Alicji")]
    [InlineData("Miriam", Sex.Female, "Miriam")]
    public void Genitive(string name, Sex sex, string expected) =>
        Assert.Equal(expected, PolishGrammar.Genitive(name, sex));
}

public class RelationshipTests
{
    // A small family:
    //   1 Józef + 2 Marianna
    //     ├─ 5 Jan + 6 Helena ── 9 Michał + 10 Teresa ── 15 Piotr
    //     │                   └─ 11 Krystyna + 18 Marek ── 19 Ewa
    //     └─ 7 Antoni
    //   3 Stanisław + 4 Zofia ── 6 Helena, 8 Franciszek
    private static FamilyGraph Graph()
    {
        Person P(int id, string name, Sex sex, int? father = null, int? mother = null) =>
            new() { Id = id, FirstName = name, LastName = "X", Sex = sex, FatherId = father, MotherId = mother };
        var people = new[]
        {
            P(1, "Józef", Sex.Male), P(2, "Marianna", Sex.Female), P(3, "Stanisław", Sex.Male), P(4, "Zofia", Sex.Female),
            P(5, "Jan", Sex.Male, 1, 2), P(6, "Helena", Sex.Female, 3, 4), P(7, "Antoni", Sex.Male, 1, 2),
            P(8, "Franciszek", Sex.Male, 3, 4), P(9, "Michał", Sex.Male, 5, 6), P(10, "Teresa", Sex.Female),
            P(11, "Krystyna", Sex.Female, 5, 6), P(15, "Piotr", Sex.Male, 9, 10), P(18, "Marek", Sex.Male),
            P(19, "Ewa", Sex.Female, 18, 11),
        };
        var marriages = new[]
        {
            new Marriage { HusbandId = 1, WifeId = 2 }, new Marriage { HusbandId = 3, WifeId = 4 },
            new Marriage { HusbandId = 5, WifeId = 6 }, new Marriage { HusbandId = 9, WifeId = 10 },
            new Marriage { HusbandId = 18, WifeId = 11 },
        };
        return new FamilyGraph(people, marriages);
    }

    private static string Terms(int from, int to) =>
        string.Join(" / ", RelationshipFinder.Find(Graph(), from, to)!.Terms.Select(t => t.Pl));

    [Theory]
    [InlineData(9, 1, "dziadek")]
    [InlineData(15, 1, "pradziadek")]
    [InlineData(1, 15, "prawnuk")]
    [InlineData(9, 11, "siostra")]
    [InlineData(9, 7, "stryj")]          // father's brother
    [InlineData(9, 8, "wuj")]            // mother's brother
    [InlineData(7, 9, "bratanek")]
    [InlineData(8, 11, "siostrzenica")]
    [InlineData(15, 19, "kuzynka")]
    [InlineData(10, 5, "teść")]
    [InlineData(5, 10, "synowa")]
    [InlineData(6, 18, "zięć")]
    [InlineData(10, 11, "szwagierka")]
    [InlineData(11, 10, "bratowa")]
    public void Names_relations(int from, int to, string expected) => Assert.Equal(expected, Terms(from, to));

    [Fact]
    public void Chains_terms_and_builds_sentences()
    {
        var g = Graph();
        var result = RelationshipFinder.Find(g, 15, 8)!; // Piotr → grandmother's brother
        Assert.Equal("babcia / brat", string.Join(" / ", result.Terms.Select(t => t.Pl)));
        Assert.Equal("Franciszek to brat babci Piotra", RelationshipNamer.SentencePl(g.Get(15)!, g.Get(8)!, result.Terms));
        Assert.Equal("Franciszek is Piotr's grandmother's brother", RelationshipNamer.SentenceEn(g.Get(15)!, g.Get(8)!, result.Terms));
    }

    [Fact]
    public void Returns_null_when_unrelated()
    {
        var g = new FamilyGraph([new Person { Id = 1, Sex = Sex.Male }, new Person { Id = 2, Sex = Sex.Female }], []);
        Assert.Null(RelationshipFinder.Find(g, 1, 2));
    }

    [Fact]
    public void Married_women_show_husband_surname_with_maiden_name()
    {
        var g = new FamilyGraph(
            [new Person { Id = 1, LastName = "Nowak", Sex = Sex.Male }, new Person { Id = 2, LastName = "Lis", Sex = Sex.Female },
             new Person { Id = 3, LastName = "Lis", Sex = Sex.Female, SurnameOverride = "Lis-Nowak" }],
            [new Marriage { HusbandId = 1, WifeId = 2 }, new Marriage { HusbandId = 1, WifeId = 3, Order = 2 }]);
        Assert.Equal("Nowak (Lis)", g.DisplaySurname(g.Get(2)!));
        Assert.Equal("Lis-Nowak", g.DisplaySurname(g.Get(3)!));
        Assert.Equal("Nowak", g.DisplaySurname(g.Get(1)!));
    }
}
