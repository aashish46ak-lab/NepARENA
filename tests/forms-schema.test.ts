import { describe, expect, it } from "bun:test";
import {
  emptyField,
  emptyForm,
  formNeedsLogin,
  isFormOpen,
  validateAnswers,
} from "../src/lib/forms-schema";

describe("registration form rules", () => {
  it("requires sign-in when a visible image or file field exists", () => {
    const image = { ...emptyField(), field_type: "image" as const };
    const hiddenFile = { ...emptyField(), field_type: "file" as const, visible: false };

    expect(formNeedsLogin([image])).toBe(true);
    expect(formNeedsLogin([hiddenFile])).toBe(false);
  });

  it("enforces capacity and closing dates", () => {
    const form = {
      ...emptyForm(crypto.randomUUID()),
      status: "active" as const,
      max_registrations: 12,
      registration_count: 12,
    };

    expect(isFormOpen(form)).toBe(false);
    expect(isFormOpen({ ...form, registration_count: 11 })).toBe(true);
    expect(isFormOpen({ ...form, registration_count: 0, end_date: new Date(Date.now() - 1000).toISOString() })).toBe(false);
  });

  it("validates a concrete required answer and rejects invalid choices", () => {
    const field = {
      ...emptyField(),
      label: "Team Size",
      field_type: "radio" as const,
      required: true,
      options: ["Solo", "Duo"],
    };

    expect(validateAnswers([field], { [field.id]: "Duo" })).toEqual({ [field.id]: "Duo" });
    expect(() => validateAnswers([field], { [field.id]: "Squad" })).toThrow("Invalid Team Size option");
    expect(() => validateAnswers([field], {})).toThrow("Team Size is required");
  });
});
