import { zValidator } from "@hono/zod-validator";
import type { ZodType } from "zod";
import { validationBody } from "./errors";

type Target = "json" | "query" | "param" | "form";

/** zValidator that answers failures in the API's { error_code, message, details } shape (422). */
export const validate = <T extends ZodType>(target: Target, schema: T) =>
  zValidator(target, schema, (result, c) => {
    if (!result.success) {
      return c.json(validationBody(result.error.issues), 422);
    }
  });
