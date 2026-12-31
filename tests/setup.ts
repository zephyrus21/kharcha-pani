// Tests write and delete rows, so they always use this local database, whatever DATABASE_URL says.
process.env.DATABASE_URL = "postgres://kharcha:kharcha@localhost:5433/kharcha_test";
