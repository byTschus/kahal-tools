/** Vor testEnv.js importieren: Der Demo-Test bekommt eine eigene Datenbank, weil Testdateien gleichzeitig laufen */
process.env.TEST_DB_PART = 'demo';
