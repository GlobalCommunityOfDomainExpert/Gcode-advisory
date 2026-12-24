/** Where the two databases cannot share one statement. DB_DRIVER is what the database package reads. */
export const isPostgres = () => process.env.DB_DRIVER === "postgres";
