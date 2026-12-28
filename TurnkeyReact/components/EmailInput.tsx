import * as React from "react";
import { Input } from "../components/ui/input";
import { useThemedStyles } from '../turnkeyStyle';
import { ActivityIndicator, Image, View, TouchableOpacity } from "react-native";
import { Text } from './ui/text';
import { useState } from 'react';
import { TurnkeyConfigs } from "../sharedConfigs";
import { currentTheme } from "../../rn_style/themes/currentTheme";
import { useLocalizedString } from '../../useLocalizedString';

interface EmailInputProps {
  configs: TurnkeyConfigs;
  disabled: boolean;
  isSending: boolean;
  onSubmit: (email: string) => void;
  focusChanged: (isFocused: boolean) => void;
}

export const EmailInput = ({
  configs,
  disabled,
  isSending,
  onSubmit,
  focusChanged,
}: EmailInputProps) => {
  const [email, setEmail] = useState<string>('');
  const [isValidEmail, setIsValidEmail] = useState<boolean>(false);
  const styles = useThemedStyles(currentTheme);

  const emailPlaceholder = useLocalizedString("APP.TURNKEY_ONBOARD.EMAIL_PLACEHOLDER");
  const emailLabel = useLocalizedString("APP.GENERAL.EMAIL");

  const defaultEmail = configs.isSamsungDevice ? ' ' : ''; // Workaround for a React Native bug on Samsung devices

  return (
    <View style={{ flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "center" }}>
      {configs.isSamsungDevice ? (
        <Text style={{
          fontSize: currentTheme.fontSizes.medium,
          color: currentTheme.colors.textTertiary,
        }}>
          {emailLabel + ":"}
        </Text>
      ) : (
        <Image
          source={require('../../rn_style/assets/icon_mail.png')}
          style={{
            width: 24,
            height: 24,
            tintColor: currentTheme.colors.textTertiary,
            marginLeft: 8,
          }}
        />
      )}

      <Input
        style={styles.emailInput}
        autoCapitalize="none"
        autoComplete="email"
        autoCorrect={false}
        keyboardType="email-address"
        placeholderTextColor={currentTheme.colors.textTertiary}
        placeholder={emailPlaceholder || "Email"}
        value={email && email.length > 0 ? email : defaultEmail} // Workaround for a React Native bug on Samsung devices
        onChangeText={(text: string) => {
          const trimmedText = text.trim();
          setEmail(trimmedText);
          const isValid = validateEmail(trimmedText);
          setIsValidEmail(isValid);
        }}
        onFocus={(e) => {
          focusChanged(true);
        }}
        onBlur={() =>
          focusChanged(false)
        }
      />

      <TouchableOpacity
        disabled={disabled || isSending || !isValidEmail}
        onPress={() => onSubmit(email)}
        style={[
          styles.sendButton,
          { backgroundColor: isValidEmail ? currentTheme.colors.purple : currentTheme.colors.textTertiary }
        ]}
      >
        {isSending ? (
          <ActivityIndicator style={{ width: 12, height: 12 }} size={12} color={currentTheme.colors.white} />
        ) : (
          <Image
            source={require('../../rn_style/assets/icon_arrow.png')}
            style={{ width: 12, height: 12, tintColor: currentTheme.colors.white }}
          />
        )}
      </TouchableOpacity>
    </View>
  );
};

const validateEmail = (email: string | undefined) => {
  if (!email) return false;
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  return emailRegex.test(email);
};
