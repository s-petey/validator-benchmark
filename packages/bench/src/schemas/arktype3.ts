import { type } from "arktype";

// Benchmarks arktype without precompiling; arktype3aot.ts is the precompiled variant.
// @ark-runtime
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

// @ark-runtime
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
