import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { privacyPolicyVersion } from "@/lib/privacy";

const signupMigration = readFileSync(
  resolve(process.cwd(), "supabase/migrations/20261124130000_signup_privacy_policy_version.sql"),
  "utf8",
);

describe("privacy policy signup metadata", () => {
  it("uses the current frontend policy version in the email signup trigger", () => {
    expect(signupMigration).toContain(
      `NEW.raw_user_meta_data->>'privacy_policy_version' IS DISTINCT FROM '${privacyPolicyVersion}'`,
    );
  });
});
