import { SharedNativeModule } from "../../SharedNativeModule";

// TODO(localization): there is no string for this in v4-localization yet. Same copy as v4-web.
const TURNSTILE_REFUSED_MESSAGE = "The security check could not be completed. Please try again.";

/** What to tell the user about an error from the indexer's email sign-in endpoints. */
export const getTurnkeyErrorMessage = async (error: unknown): Promise<string> => {
  const message = error instanceof Error ? error.message : String(error);

  // Turnkey gives one answer for a wrong code and for one entered too late, so they cannot be
  // told apart here.
  if (
    message.includes("OTP code has either expired or is invalid") ||
    message.includes("Invalid OTP code")
  ) {
    return SharedNativeModule.localize("APP.ONBOARDING.INVALID_CODE", {});
  }

  // The token a correct code was exchanged for was used too late
  if (message.includes("OTP") && /expired/i.test(message)) {
    return SharedNativeModule.localize("APP.TRADE.EXPIRED", {});
  }

  // Too many requests to the indexer, or too many codes requested from Turnkey
  if (
    message.includes("Too many requests") ||
    message.includes("Max number of OTPs have been initiated")
  ) {
    return SharedNativeModule.localize("APP.EMAIL_NOTIFICATIONS.ERROR_MANY_REQUESTS", {});
  }

  // The indexer refused the bot check: the request had no token, or one it did not accept
  const reason = message.includes("turnstileToken")
    ? TURNSTILE_REFUSED_MESSAGE
    : message.replace("Backend Error: ", "");
  return SharedNativeModule.localize("ERRORS.GENERAL.SOMETHING_WENT_WRONG_WITH_MESSAGE", {
    ERROR_MESSAGE: reason,
  });
};
