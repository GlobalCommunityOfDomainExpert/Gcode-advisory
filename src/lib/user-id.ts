// A user id is a number of up to 40 digits on Oracle and a uuid on Postgres (the shared public schema).
// Ids travel as text either way: bound without a cast, Oracle reads them as NUMBER and Postgres as uuid.
export const USER_ID = "[0-9]{1,40}|[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}";

const WHOLE = new RegExp(`^(?:${USER_ID})$`);

export const isUserId = (value: string | null | undefined): value is string => !!value && WHOLE.test(value);
