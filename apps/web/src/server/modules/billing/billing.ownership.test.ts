import { describe, expect, it } from "vitest";

import { ownershipKeyForObject, ownershipKeyFromPayload } from "./billing.ownership";

describe("ownershipKeyForObject", () => {
  it("keys on the customer when the object carries one", () => {
    expect(ownershipKeyForObject({ customer: "cus_123" })).toBe("customer:cus_123");
  });

  it("prefers the customer over a subscription and an id", () => {
    expect(ownershipKeyForObject({ customer: "cus_123", id: "obj_1", subscription: "sub_1" })).toBe(
      "customer:cus_123",
    );
  });

  it("keys on the subscription when there is no customer", () => {
    expect(ownershipKeyForObject({ subscription: "sub_123" })).toBe("subscription:sub_123");
  });

  it("prefers the subscription over the object id", () => {
    expect(ownershipKeyForObject({ id: "obj_1", subscription: "sub_123" })).toBe(
      "subscription:sub_123",
    );
  });

  it("keys on the object id when it has neither customer nor subscription", () => {
    expect(ownershipKeyForObject({ id: "obj_123" })).toBe("object:obj_123");
  });

  it("ignores identity fields that are not strings", () => {
    expect(ownershipKeyForObject({ customer: { id: "cus_123" } })).toBe("owner:unknown");
    expect(ownershipKeyForObject({ id: 42 })).toBe("owner:unknown");
    expect(ownershipKeyForObject({ subscription: null })).toBe("owner:unknown");
  });

  it("falls back to the unknown owner for non-objects", () => {
    expect(ownershipKeyForObject(null)).toBe("owner:unknown");
    expect(ownershipKeyForObject(undefined)).toBe("owner:unknown");
    expect(ownershipKeyForObject("cus_123")).toBe("owner:unknown");
  });

  it("falls back to the unknown owner for an object with no identity field", () => {
    expect(ownershipKeyForObject({ amount: 100 })).toBe("owner:unknown");
  });
});

describe("ownershipKeyFromPayload", () => {
  it("keys on the object nested in the event payload", () => {
    expect(ownershipKeyFromPayload({ data: { object: { customer: "cus_123" } } })).toBe(
      "customer:cus_123",
    );
  });

  it("keys on a subscription nested in the event payload", () => {
    expect(ownershipKeyFromPayload({ data: { object: { subscription: "sub_123" } } })).toBe(
      "subscription:sub_123",
    );
  });

  it("falls back to the unknown owner when the payload has no data", () => {
    expect(ownershipKeyFromPayload({})).toBe("owner:unknown");
    expect(ownershipKeyFromPayload(null)).toBe("owner:unknown");
    expect(ownershipKeyFromPayload("event")).toBe("owner:unknown");
  });

  it("falls back to the unknown owner when data holds no object", () => {
    expect(ownershipKeyFromPayload({ data: null })).toBe("owner:unknown");
    expect(ownershipKeyFromPayload({ data: { previous_attributes: {} } })).toBe("owner:unknown");
    expect(ownershipKeyFromPayload({ data: "not-an-object" })).toBe("owner:unknown");
  });
});
