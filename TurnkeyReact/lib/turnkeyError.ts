import { SharedNativeModule } from "../../SharedNativeModule";

const TURNSTILE_REFUSED_MESSAGE = "The security check could not be completed. Please try again.";

export const getTurnkeyErrorMessage = async (error: unknown): Promise<string> => {
  const message = error instanceof Error ? error.message : String(error);

  if (
    message.includes("OTP code has either expired or is invalid") ||
    message.includes("Invalid OTP code")
  ) {
    return SharedNativeModule.localize("APP.ONBOARDING.INVALID_CODE", {});
  }

  if (message.includes("OTP") && /expired/i.test(message)) {
    return SharedNativeModule.localize("APP.TRADE.EXPIRED", {});
  }

  if (
    message.includes("Too many requests") ||
    message.includes("Max number of OTPs have been initiated")
  ) {
    return SharedNativeModule.localize("APP.EMAIL_NOTIFICATIONS.ERROR_MANY_REQUESTS", {});
  }

  const reason = message.includes("turnstileToken")
    ? TURNSTILE_REFUSED_MESSAGE
    : message.replace("Backend Error: ", "");
  return SharedNativeModule.localize("ERRORS.GENERAL.SOMETHING_WENT_WRONG_WITH_MESSAGE", {
    ERROR_MESSAGE: reason,
  });
};
