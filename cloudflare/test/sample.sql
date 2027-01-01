PRAGMA defer_foreign_keys = true;
INSERT INTO people (id, firstName, lastName, surnameOverride, birthYear, deathYear, sex, generation, fatherId, motherId, godfatherId, godmotherId, address, notes, isVisible, lastEditedBy, updatedAt) VALUES
(1, 'Józef', 'Nowak', NULL, 1880, 1950, 'male', 0, NULL, NULL, NULL, NULL, 'Kraków', 'Kowal, miał kuźnię przy rynku.', 1, 'admin', NULL),
(2, 'Marianna', 'Lis', NULL, 1885, 1960, 'female', 0, NULL, NULL, NULL, NULL, NULL, NULL, 1, 'admin', NULL),
(3, 'Stanisław', 'Wiśniewski', NULL, 1878, 1940, 'male', 0, NULL, NULL, NULL, NULL, NULL, NULL, 1, 'admin', NULL),
(4, 'Zofia', 'Kowal', NULL, 1882, 1965, 'female', 0, NULL, NULL, NULL, NULL, NULL, NULL, 1, 'admin', NULL),
(5, 'Jan', 'Nowak', NULL, 1905, 1975, 'male', 1, 1, 2, NULL, NULL, 'Kraków, ul. Długa', 'Mówiono o nim "Janek spod lipy".', 1, 'admin', NULL),
(6, 'Helena', 'Wiśniewska', NULL, 1908, 1944, 'female', 1, 3, 4, NULL, NULL, NULL, NULL, 1, 'admin', NULL),
(7, 'Antoni', 'Nowak', NULL, 1910, 1990, 'male', 1, 1, 2, NULL, NULL, NULL, NULL, 1, 'admin', NULL),
(8, 'Franciszek', 'Wiśniewski', NULL, 1906, 1980, 'male', 1, 3, 4, NULL, NULL, NULL, NULL, 1, 'admin', NULL),
(9, 'Michał', 'Nowak', NULL, 1930, 2010, 'male', 2, 5, 6, 7, NULL, NULL, NULL, 1, 'admin', NULL),
(10, 'Teresa', 'Mazur', NULL, 1933, 2015, 'female', 2, NULL, NULL, NULL, NULL, NULL, NULL, 1, 'admin', NULL),
(11, 'Krystyna', 'Nowak', NULL, 1935, NULL, 'female', 2, 5, 6, 8, NULL, NULL, NULL, 1, 'admin', NULL),
(12, 'Bronisława', 'Kowalczyk', NULL, 1915, 2001, 'female', 1, NULL, NULL, NULL, NULL, NULL, NULL, 1, 'admin', NULL),
(13, 'Paweł', 'Nowak', NULL, 1948, NULL, 'male', 2, 5, 12, NULL, NULL, NULL, NULL, 1, 'admin', NULL),
(14, 'Barbara', 'Wiśniewska', NULL, 1935, 2020, 'female', 2, 8, NULL, NULL, NULL, NULL, NULL, 1, 'admin', NULL),
(15, 'Piotr', 'Nowak', NULL, 1958, NULL, 'male', 3, 9, 10, 13, 11, NULL, NULL, 1, 'admin', NULL),
(16, 'Anna', 'Nowak', NULL, 1960, NULL, 'female', 3, 9, 10, NULL, NULL, NULL, NULL, 0, 'admin', NULL),
(17, NULL, 'Nowak', NULL, 1962, NULL, 'male', 3, 9, 10, NULL, NULL, NULL, NULL, 1, 'admin', NULL),
(18, 'Marek', 'Kowalski', NULL, 1957, NULL, 'male', 3, NULL, NULL, NULL, NULL, NULL, NULL, 1, 'admin', NULL),
(19, 'Ewa', 'Kowalska', NULL, 1980, NULL, 'female', 4, 18, 11, NULL, NULL, NULL, NULL, 1, 'admin', NULL),
(20, 'Tomasz', 'Nowak', NULL, 1985, NULL, 'male', 4, 15, NULL, NULL, NULL, NULL, NULL, 1, 'admin', NULL),
(21, 'Alicja', 'Nowak', NULL, 2010, NULL, 'female', 5, 20, NULL, NULL, NULL, NULL, NULL, 1, 'admin', NULL),
(22, 'Wincenty', 'Lis', NULL, 1850, 1920, 'male', 0, NULL, NULL, NULL, NULL, NULL, NULL, 1, 'admin', NULL),
(23, 'Jadwiga', 'Nowak', 'Nowak-Zielińska', 1912, 1999, 'female', 1, 1, 2, NULL, NULL, NULL, 'Siostra Jana.', 1, 'admin', NULL);
INSERT INTO marriages (id, husbandId, wifeId, position, note) VALUES
(1, 1, 2, 1, '1904'),
(2, 3, 4, 1, NULL),
(3, 5, 6, 1, '1929'),
(4, 5, 12, 2, '1946'),
(5, 9, 10, 1, '1956'),
(6, 18, 11, 1, '1979');
INSERT INTO photos (id, fileName, kind, category, year, description, isWedding, isCommunion, width, height, uploadedBy, createdAt) VALUES
(1, '46c6af060f1c4e399d123bf56ff87467.jpg', 'portrait', NULL, 1930, NULL, 0, 0, 200, 260, 'import', '2027-01-01T00:35:16.329Z'),
(2, 'b6fca0d73eda42a290776f861fd97e92.jpg', 'portrait', NULL, 1929, NULL, 1, 0, 200, 260, 'import', '2027-01-01T00:35:16.355Z'),
(3, '77da83ca1c444fc8a0946822ef32a506.jpg', 'portrait', NULL, 1960, NULL, 0, 0, 200, 260, 'import', '2027-01-01T00:35:16.358Z'),
(4, '05450a2b26d34c7fa3edfe5bfc458692.jpg', 'portrait', NULL, 1955, NULL, 0, 0, 200, 260, 'import', '2027-01-01T00:35:16.361Z'),
(5, 'd48d0bb916e3437db8d16301ef49c75d.jpg', 'group', 'anniversaries', 1938, 'Rodzina Nowaków przed domem', 0, 0, 1200, 800, 'import', '2027-01-01T00:35:16.374Z'),
(6, 'abb5dbb9cea0423894e247d59f3dba95.jpg', 'group', 'weddings', 1956, 'Ślub Michała i Teresy', 0, 0, 1200, 800, 'import', '2027-01-01T00:35:16.395Z');
INSERT INTO photoTags (id, photoId, personId, polygon) VALUES
(1, 1, 1, NULL),
(2, 2, 5, NULL),
(3, 3, 9, NULL),
(4, 4, 11, NULL),
(5, 5, 5, '100,200,300,200,300,750,100,750'),
(6, 5, 6, '400,220,600,220,600,750,400,750'),
(7, 5, 9, '700,450,840,450,840,750,700,750'),
(8, 5, 11, '900,470,1040,470,1040,750,900,750'),
(9, 6, 9, '250,150,550,150,550,780,250,780'),
(10, 6, 10, '650,170,950,170,950,780,650,780');
INSERT INTO messages (id, time, name, email, message, isRead) VALUES
(1, '2016-05-03T16:22:10.000Z', NULL, NULL, 'Imie: Kasia, email: kasia@example.com, Wiadomość: Mam zdjęcia dziadka Józefa!', 1);
INSERT INTO auditLog (id, time, username, action) VALUES
(1, '2027-01-01T00:35:16.412Z', 'import', 'Imported 23 people from legacy-sample.sql');
UPDATE settings SET siteName = 'Famuła', headline = 'Rodzina Nowaków i Wiśniewskich', aboutHtml = '<p>Strona rodzinna; dane zbierane od 2004 roku.</p><p><b>Dziękujemy</b> wszystkim za zdjęcia!</p><script>alert(1)</script>', adminEmail = 'admin@example.com';
UPDATE meta SET version = lower(hex(randomblob(8)));
