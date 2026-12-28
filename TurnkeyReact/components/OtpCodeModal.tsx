import React, { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Image, KeyboardAvoidingView, Modal, Platform, View } from "react-native";
import { OtpInput, type OtpInputRef } from "react-native-otp-entry";
import { currentTheme } from "../../rn_style/themes/currentTheme";
import { SharedNativeModule } from "../../SharedNativeModule";
import { useLocalizedString } from "../../useLocalizedString";
import { useAuthRelay } from "../hooks/useAuthRelay";
import { EMAIL_OTP_LENGTH } from "../lib/emailOtp";
import { getTurnkeyErrorMessage } from "../lib/turnkeyError";
import { DydxTurnkeySession } from "../providers/dydxTurnkeySession";
import { TurnkeyConfigs } from "../sharedConfigs";
import { useThemedStyles } from "../turnkeyStyle";
import { TurnstileCheck, type TurnstileHandle } from "./TurnstileCheck";
import { Button } from "./ui/button";
import { Text } from "./ui/text";

const RESEND_DELAY_MS = 15_000;

type OtpCodeDialogProps = {
  userEmail: string;
  configs: TurnkeyConfigs;
  onClose: () => void;
  onSignedIn: (session: DydxTurnkeySession) => void;
};

type OtpCodeModalProps = Omit<OtpCodeDialogProps, "userEmail"> & {
  /** The address the code was sent to. The modal shows while there is one. */
  userEmail: string | null;
};

/** Where the user enters the code from their email. Stays up until the app is done signing in. */
export const OtpCodeModal = ({ userEmail, ...props }: OtpCodeModalProps) => {
  const styles = useThemedStyles(currentTheme);

  return (
    <Modal
      visible={userEmail !== null}
      transparent
      animationType="fade"
      onRequestClose={props.onClose}
    >
      <KeyboardAvoidingView
        style={styles.modalOverlay}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        {userEmail !== null && <OtpCodeDialog userEmail={userEmail} {...props} />}
      </KeyboardAvoidingView>
    </Modal>
  );
};

const OtpCodeDialog = ({ userEmail, configs, onClose, onSignedIn }: OtpCodeDialogProps) => {
  const { sendEmailOtp, verifyEmailOtp } = useAuthRelay();
  const styles = useThemedStyles(currentTheme);
  const otpInputRef = useRef<OtpInputRef>(null);
  const turnstileRef = useRef<TurnstileHandle>(null);

  const [otpCode, setOtpCode] = useState("");
  const [isVerifying, setIsVerifying] = useState(false);
  const [isResending, setIsResending] = useState(false);
  const [canResend, setCanResend] = useState(false);
  const [resentCount, setResentCount] = useState(0);
  const [error, setError] = useState<string | null>(null);

  const title = useLocalizedString("APP.ONBOARDING.ENTER_OTP_CODE");
  const description = useLocalizedString("APP.ONBOARDING.CHECK_EMAIL_FOR_OTP_CODE", { EMAIL: userEmail });
  const continueText = useLocalizedString("APP.COMPLIANCE_MODAL.CONTINUE");
  const resendText = useLocalizedString("APP.ONBOARDING.RESEND_CODE");
  const resentText = useLocalizedString("APP.TURNKEY_ONBOARD.SIGN_IN_EMAIL_RESENT", { EMAIL: userEmail });

  const isBusy = isVerifying || isResending;
  const isCodeComplete = otpCode.length === EMAIL_OTP_LENGTH;

  // Starts over with every code that is sent
  useEffect(() => {
    setCanResend(false);
    const timeout = setTimeout(() => setCanResend(true), RESEND_DELAY_MS);
    return () => clearTimeout(timeout);
  }, [resentCount]);

  // The input loses focus while it is disabled
  useEffect(() => {
    if (!isBusy) {
      otpInputRef.current?.focus();
    }
  }, [isBusy]);

  const handleSubmit = async (code: string) => {
    if (isBusy) {
      return;
    }
    setIsVerifying(true);
    setError(null);

    try {
      // Left in the verifying state when this succeeds: the app takes over from here, and closes
      // the sign-in screen or this modal when it is done.
      onSignedIn(await verifyEmailOtp({ otpCode: code, configs }));
    } catch (err) {
      setError(await getTurnkeyErrorMessage(err));
      setIsVerifying(false);
    }
  };

  const handleResend = async () => {
    SharedNativeModule.trackEvent("TurnkeyResendEMailClick", {});
    setIsResending(true);
    setError(null);

    try {
      const turnstileToken = await turnstileRef.current?.getToken();
      await sendEmailOtp({ userEmail, turnstileToken, configs });
      // Only the newest code is checked from here on, so what was typed of the last one goes
      otpInputRef.current?.clear();
      setOtpCode("");
      setResentCount((count) => count + 1);
    } catch (err) {
      setError(await getTurnkeyErrorMessage(err));
    } finally {
      setIsResending(false);
    }
  };

  return (
    <View style={styles.modalDialog}>
      <View style={{ width: "100%", alignItems: "flex-end" }}>
        <Button onPress={onClose} hitSlop={12}>
          <Image
            source={require("../../rn_style/assets/x-mark.png")}
            style={{ width: 16, height: 16, tintColor: currentTheme.colors.textPrimary }}
          />
        </Button>
      </View>

      <Image
        source={require("../../rn_style/assets/icon_mail2.png")}
        style={{
          width: 48,
          height: 48,
          tintColor: currentTheme.colors.textPrimary,
          marginBottom: 12,
        }}
      />
      <Text
        style={{
          fontSize: currentTheme.fontSizes.medium,
          color: currentTheme.colors.textPrimary,
          marginBottom: 8,
        }}
      >
        {title}
      </Text>
      <Text
        style={{
          fontSize: currentTheme.fontSizes.small,
          color: currentTheme.colors.textTertiary,
          textAlign: "center",
          marginBottom: 20,
        }}
      >
        {resentCount > 0 ? resentText : description}
      </Text>

      <OtpInput
        ref={otpInputRef}
        numberOfDigits={EMAIL_OTP_LENGTH}
        type="numeric"
        disabled={isBusy}
        focusColor={currentTheme.colors.purple}
        onTextChange={(text) => {
          setOtpCode(text);
          setError(null);
        }}
        onFilled={handleSubmit}
        textInputProps={{ accessibilityLabel: title ?? undefined }}
        theme={{
          containerStyle: { width: "auto", gap: 8 },
          pinCodeContainerStyle: {
            width: 38,
            height: 48,
            borderRadius: 10,
            borderColor: error ? currentTheme.colors.red : currentTheme.colors.layer5,
          },
          pinCodeTextStyle: {
            color: currentTheme.colors.textPrimary,
            fontSize: currentTheme.fontSizes.larger,
          },
        }}
      />

      {error && (
        <Text
          role="alert"
          style={{
            fontSize: currentTheme.fontSizes.small,
            color: currentTheme.colors.red,
            textAlign: "center",
            marginTop: 12,
          }}
        >
          {error}
        </Text>
      )}

      <Button
        onPress={() => handleSubmit(otpCode)}
        disabled={!isCodeComplete || isBusy}
        style={{ alignSelf: "stretch", marginTop: 20, marginBottom: 12 }}
      >
        <View
          style={{
            height: 44,
            alignItems: "center",
            justifyContent: "center",
            borderRadius: 12,
            backgroundColor: isCodeComplete ? currentTheme.colors.purple : currentTheme.colors.layer5,
          }}
        >
          {isVerifying ? (
            <ActivityIndicator color={currentTheme.colors.white} />
          ) : (
            <Text
              style={{
                fontSize: currentTheme.fontSizes.small,
                color: isCodeComplete ? currentTheme.colors.white : currentTheme.colors.textTertiary,
              }}
            >
              {continueText}
            </Text>
          )}
        </View>
      </Button>

      <TurnstileCheck ref={turnstileRef} />

      {/* Keeps its height while there is no button, so that the dialog does not jump */}
      <View style={{ height: 40, justifyContent: "center" }}>
        {isResending && <ActivityIndicator color={currentTheme.colors.purple} />}
        {canResend && !isBusy && (
          <Button onPress={handleResend}>
            <View
              style={{
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "center",
                backgroundColor: currentTheme.colors.layer5,
                borderRadius: 999,
                paddingHorizontal: 20,
                paddingVertical: 10,
              }}
            >
              <Image
                source={require("../../rn_style/assets/icon_refresh.png")}
                style={{
                  width: 16,
                  height: 16,
                  tintColor: currentTheme.colors.purple,
                  marginRight: 6,
                }}
              />
              <Text
                style={{
                  color: currentTheme.colors.purple,
                  fontSize: currentTheme.fontSizes.small,
                }}
              >
                {resendText}
              </Text>
            </View>
          </Button>
        )}
      </View>
    </View>
  );
};
