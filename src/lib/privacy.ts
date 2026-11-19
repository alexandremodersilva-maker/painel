export const privacyPolicyVersion = "2026-11-18";

export function acceptedPrivacyMetadata() {
  return {
    privacy_policy_accepted: true,
    privacy_policy_accepted_at: new Date().toISOString(),
    privacy_policy_version: privacyPolicyVersion,
  };
}
