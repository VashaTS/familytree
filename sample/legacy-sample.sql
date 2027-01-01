-- Fictional sample data in the format of the old PHP site (all people are made up).
-- MySQL dump 10.13
/*!40101 SET NAMES utf8 */;

DROP TABLE IF EXISTS `ludzie`;
CREATE TABLE `ludzie` (
  `id` int(11) NOT NULL AUTO_INCREMENT,
  `imie` varchar(20) NOT NULL,
  `nazwisko` varchar(40) NOT NULL,
  `ur` int(4) NOT NULL DEFAULT '0',
  `zm` int(4) NOT NULL DEFAULT '0',
  `sex` char(1) NOT NULL DEFAULT 'm',
  `pok` int(2) NOT NULL DEFAULT '0',
  `rodzic1` int(11) NOT NULL DEFAULT '0',
  `rodzic2` int(11) NOT NULL DEFAULT '0',
  `rch1` int(11) NOT NULL DEFAULT '0',
  `rch2` int(11) NOT NULL DEFAULT '0',
  `zona1` int(11) NOT NULL DEFAULT '0',
  `zona2` int(11) NOT NULL DEFAULT '0',
  `zona3` int(11) NOT NULL DEFAULT '0',
  `z1s` varchar(10) NOT NULL DEFAULT '',
  `z2s` varchar(10) NOT NULL DEFAULT '',
  `z3s` varchar(10) NOT NULL DEFAULT '',
  `adres` varchar(100) NOT NULL DEFAULT '',
  `uwagi` text NOT NULL,
  `visible` int(1) NOT NULL DEFAULT '1',
  `rnazw` varchar(40) NOT NULL DEFAULT 'no',
  `byl` int(1) NOT NULL DEFAULT '0',
  `lastedit` varchar(20) NOT NULL DEFAULT '',
  PRIMARY KEY (`id`),
  KEY `rodzic1` (`rodzic1`)
) ENGINE=MyISAM DEFAULT CHARSET=latin1;
INSERT INTO `ludzie` VALUES (1,'JÃ³zef','Nowak',1880,1950,'m',0,0,0,0,0,2,0,0,'1904','','','Kraków','Kowal, miał kuźnię przy rynku.',1,'no',0,'admin'),
(2,'Marianna','Lis',1885,1960,'k',0,0,0,0,0,0,0,0,'','','','','',1,'no',0,'admin'),
(3,'StanisÅ‚aw','WiÅ›niewski',1878,1940,'m',0,0,0,0,0,4,0,0,'0000-00-00','','','','',1,'no',0,'admin'),
(4,'Zofia','Kowal',1882,1965,'k',0,0,0,0,0,0,0,0,'','','','','',1,'no',0,'admin'),
(5,'Jan','Nowak',1905,1975,'m',1,1,2,0,0,6,12,0,'1929','1946','','Kraków, ul. Długa','Mówiono o nim &quot;Janek spod lipy&quot;.',1,'no',0,'admin'),
(6,'Helena','WiÅ›niewska',1908,1944,'k',1,3,4,0,0,0,0,0,'','','','','',1,'no',0,'admin'),
(7,'Antoni','Nowak',1910,1990,'m',1,1,2,0,0,0,0,0,'','','','','',1,'no',0,'admin'),
(8,'Franciszek','Wiśniewski',1906,1980,'m',1,3,4,0,0,0,0,0,'','','','','',1,'no',0,'admin'),
(9,'MichaÅ‚','Nowak',1930,2010,'m',2,5,6,7,0,10,0,0,'1956','','','','',1,'no',0,'admin'),
(10,'Teresa','Mazur',1933,2015,'k',2,0,0,0,0,0,0,0,'','','','','',1,'no',0,'admin'),
(11,'Krystyna','Nowak',1935,0,'k',2,5,6,8,0,0,0,0,'','','','','',1,'no',0,'admin'),
(12,'BronisÅ‚awa','Kowalczyk',1915,2001,'k',1,0,0,0,0,0,0,0,'','','','','',1,'no',0,'admin'),
(13,'Paweł','Nowak',1948,0,'m',2,5,12,0,0,0,0,0,'','','','','',1,'no',0,'admin'),
(14,'Barbara','Wiśniewska',1935,2020,'k',2,8,0,0,0,0,0,0,'','','','','',1,'no',0,'admin'),
(15,'Piotr','Nowak',1958,0,'m',3,9,10,13,11,0,0,0,'','','','','',1,'no',0,'admin'),
(16,'Anna','Nowak',1960,0,'k',3,9,10,0,0,0,0,0,'','','','','',0,'no',0,'admin'),
(17,'???','Nowak',1962,0,'m',3,9,10,0,0,0,0,0,'','','','','',1,'no',0,'admin'),
(18,'Marek','Kowalski',1957,0,'m',3,0,0,0,0,11,0,0,'1979','','','','',1,'no',0,'admin'),
(19,'Ewa','Kowalska',1980,0,'k',4,18,11,0,0,0,0,0,'','','','','',1,'no',0,'admin'),
(20,'Tomasz','Nowak',1985,0,'m',4,15,0,0,0,0,0,0,'','','','','',1,'no',0,'admin'),
(21,'Alicja','Nowak',2010,0,'k',5,20,0,0,0,0,0,0,'','','','','',1,'no',0,'admin'),
(22,'Wincenty','Lis',1850,1920,'m',0,999,0,0,0,0,0,0,'','','','','',1,'no',0,'admin'),
(23,'Jadwiga','Nowak',1912,1999,'k',1,1,2,0,0,0,0,0,'','','','','Siostra Jana.',1,'Nowak-Zielińska',0,'admin');

CREATE TABLE `zdjecia` (
  `id` int(11) NOT NULL AUTO_INCREMENT,
  `path` varchar(100) NOT NULL,
  `osoby` varchar(255) NOT NULL,
  `rok` int(4) NOT NULL DEFAULT '0',
  `opis` text,
  `cat` char(1) DEFAULT 's',
  `coords` text,
  `slub` int(1) NOT NULL DEFAULT '0',
  `komunia` int(1) NOT NULL DEFAULT '0',
  PRIMARY KEY (`id`)
) ENGINE=MyISAM DEFAULT CHARSET=latin1;
INSERT INTO `zdjecia` (`id`,`path`,`osoby`,`rok`,`opis`,`cat`,`coords`,`slub`,`komunia`) VALUES (1,'gfx/zdj1001.jpg','1',1930,'','','',0,0),
(2,'gfx/zdj1002.jpg','5',1929,'','','',1,0),
(3,'gfx/zdj1003.jpg','9',1960,'','','',0,0),
(4,'gfx/zdj1004.jpg','11',1955,'','','',0,0),
(5,'gfx/gru1001.jpg','0,5,6,9,11,0',1938,'Rodzina NowakÃ³w przed domem','l','100,200,300,200,300,750,100,750:400,220,600,220,600,750,400,750:700,450,840,450,840,750,700,750:900,470,1040,470,1040,750,900,750',0,0),
(6,'gfx/gru1002.jpg','0,9,10,0',1956,'Ślub Michała i Teresy','s','250,150,550,150,550,780,250,780:650,170,950,170,950,780,650,780',0,0),
(7,'gfx/missing.jpg','7',1950,'','','',0,0);

CREATE TABLE `users` (
  `id` int(11) NOT NULL AUTO_INCREMENT,
  `name` varchar(20) NOT NULL,
  `pass` varchar(64) NOT NULL,
  `ssid` varchar(32) DEFAULT NULL,
  `ssid_time` int(11) DEFAULT NULL,
  `flags` text,
  `description` text,
  PRIMARY KEY (`id`)
) ENGINE=MyISAM DEFAULT CHARSET=latin1;
INSERT INTO `users` VALUES (1,'admin','22d7bf8c377f7a1ab75cda989bfae662',NULL,NULL,',menu2view,menu3view,personadd,persondel,personedit,picadd,picdel,picedit,grupersonadd,grupersondel,useredit,useradd,','administrator'),
(2,'ciocia','08b8df59c50bdc3c98049d88c05d9479dc08d993369e089ea63e435099e55bdb',NULL,NULL,',menu2view,personadd,personedit,picadd,','no'),
(3,'kuzyn','22d7bf8c377f7a1ab75cda989bfae662',NULL,NULL,'0,0','only views');

CREATE TABLE `settings` (
  `edit_pp` int(3) NOT NULL,
  `site_name` varchar(20) NOT NULL,
  `main_opis` text,
  `all_podmenu` text,
  `about` text,
  `admin_mail` varchar(30),
  `stats_ll` int(2)
) ENGINE=MyISAM DEFAULT CHARSET=latin1;
INSERT INTO `settings` VALUES (50,'Famuła','Rodzina NowakÃ³w i WiÅ›niewskich','','<p>Strona rodzinna; dane zbierane od 2004 roku.</p><p><b>Dziękujemy</b> wszystkim za zdjęcia!</p><script>alert(1)</script>','admin@example.com',5);

CREATE TABLE `opinie` (`id` int(11) NOT NULL AUTO_INCREMENT, `tresc` text, `time` datetime, `ip` varchar(40), PRIMARY KEY (`id`));
INSERT INTO `opinie` VALUES (1,'Imie: Kasia, email: kasia@example.com, Wiadomość: Mam zdjęcia dziadka Józefa!','2016-05-03 18:22:10','127.0.0.1');

CREATE TABLE `logs` (`id` int(11) NOT NULL AUTO_INCREMENT, `user` varchar(30), `action` text, `time` datetime, PRIMARY KEY (`id`));
INSERT INTO `logs` VALUES (1,'admin','Zalogował się','2017-12-24 20:00:00'),(2,'admin','Dodano Alicja Nowak','2017-12-24 20:05:00');

CREATE TABLE `banip` (`ip` varchar(40), `owner` varchar(40), `reason` text, `date` date);
