import React, { useRef, useState } from "react";
import { View } from "react-native";
import { currentTheme } from "../../rn_style/themes/currentTheme";
import { SharedNativeModule } from "../../SharedNativeModule";
import { useAuthRelay } from "../hooks/useAuthRelay";
import { getTurnkeyErrorMessage } from "../lib/turnkeyError";
import { DydxTurnkeySession } from "../providers/dydxTurnkeySession";
import { TurnkeyConfigs } from "../sharedConfigs";
import { useThemedStyles } from "../turnkeyStyle";
import { EmailInput } from "./EmailInput";
import { OtpCodeModal } from "./OtpCodeModal";
import { TurnstileCheck, type TurnstileHandle } from "./TurnstileCheck";
import { Text } from "./ui/text";

type EmailSignInProps = {
  configs: TurnkeyConfigs;
  /** Called with the new session, and with what to call once the app is done signing in. */
  onSignedIn: (session: DydxTurnkeySession, onFinished: () => void) => void;
};

/** The email row of the sign-in screen, and the code screen that follows it. */
export const EmailSignIn = ({ configs, onSignedIn }: EmailSignInProps) => {
  const { state, clearError, sendEmailOtp } = useAuthRelay();
  const styles = useThemedStyles(currentTheme);
  const turnstileRef = useRef<TurnstileHandle>(null);

  const [isFocused, setIsFocused] = useState(false);
  const [isSending, setIsSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // The address a code was sent to, while the user is to enter it
  const [codeSentTo, setCodeSentTo] = useState<string | null>(null);

  const closeCodeModal = () => setCodeSentTo(null);

  const handleSubmit = async (email: string) => {
    SharedNativeModule.trackEvent("TurnkeyLoginInitiated", { "signinMethod": "email" });
    setIsSending(true);
    setError(null);
    clearError();

    try {
      const turnstileToken = await turnstileRef.current?.getToken();
      await sendEmailOtp({ userEmail: email, turnstileToken, configs });
      setCodeSentTo(email);
    } catch (err) {
      // No code was sent, so there is nothing to enter one for
      setError(await getTurnkeyErrorMessage(err));
    } finally {
      setIsSending(false);
    }
  };

  return (
    <View>
      <View style={[styles.emailRow, { borderColor: isFocused ? currentTheme.colors.purple : currentTheme.colors.layer4 }]}>
        <EmailInput
          configs={configs}
          disabled={!!state.loading}
          isSending={isSending}
          onSubmit={handleSubmit}
          focusChanged={setIsFocused}
        />
      </View>

      <TurnstileCheck ref={turnstileRef} />

      {error && (
        <Text role="alert" style={{ color: currentTheme.colors.red, marginBottom: 20, textAlign: "center" }}>
          {error}
        </Text>
      )}

      <OtpCodeModal
        userEmail={codeSentTo}
        configs={configs}
        onClose={closeCodeModal}
        onSignedIn={(session) => onSignedIn(session, closeCodeModal)}
      />
    </View>
  );
};
