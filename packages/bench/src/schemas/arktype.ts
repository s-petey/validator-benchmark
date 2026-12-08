import { type } from "arktype2";

export const baseSchema = type({
  name: {
    first: "string",
    last: "string",
  },
  login: {
    email: "string",
    password: "string",
  },
  organization_id: "string",
  requested_at: "string",
});

export const detailsSchema = type({
  name: {
    first: "0 < string <= 999",
    last: "0 < string <= 999",
  },
  login: {
    email: "string.email",
    password: "12 <= string < 50",
  },
  organization_id: "string.uuid",
  requested_at: "string.date",
});
