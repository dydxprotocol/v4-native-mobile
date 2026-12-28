import React, { forwardRef, useEffect, useImperativeHandle, useMemo, useRef, useState } from "react";
import { Linking, StyleSheet, View } from "react-native";
import { WebView, type WebViewMessageEvent } from "react-native-webview";
import { currentTheme } from "../../rn_style/themes/currentTheme";
import { TURNSTILE_BASE_URL, TURNSTILE_SITE_KEY } from "../lib/constants";
import { getTurnstileHtml, type TurnstileMessage } from "../lib/turnstileHtml";

const CHALLENGE_TIMEOUT_MS = 20_000;

const DEFAULT_WIDGET_HEIGHT = 65;

export type TurnstileHandle = {
  getToken: () => Promise<string | undefined>;
};

type Challenge = {
  id: number;
  resolve: (token: string | undefined) => void;
  reject: (error: Error) => void;
  timeout?: ReturnType<typeof setTimeout>;
};

export const TurnstileCheck = forwardRef<TurnstileHandle>((_props, ref) => {
  const [challengeId, setChallengeId] = useState<number | null>(null);
  const [isInteractive, setIsInteractive] = useState(false);
  const [widgetHeight, setWidgetHeight] = useState(DEFAULT_WIDGET_HEIGHT);

  const challengeRef = useRef<Challenge | null>(null);
  const challengeCountRef = useRef(0);

  const endChallenge = () => {
    const ended = challengeRef.current;
    clearTimeout(ended?.timeout);
    challengeRef.current = null;
    setChallengeId(null);
    setIsInteractive(false);
    return ended;
  };

  const failChallenge = (reason: string) => {
    const failed = endChallenge();
    if (failed) {
      console.warn("Turnstile:", reason);
      failed.resolve(undefined);
    }
  };

  const restartTimeout = () => {
    const challenge = challengeRef.current;
    if (challenge) {
      clearTimeout(challenge.timeout);
      challenge.timeout = setTimeout(
        () => failChallenge("no answer in time"),
        CHALLENGE_TIMEOUT_MS,
      );
    }
  };

  useImperativeHandle(ref, () => ({
    getToken: () => {
      if (!TURNSTILE_SITE_KEY) {
        return Promise.resolve(undefined);
      }
      failChallenge("replaced by a newer request");

      return new Promise<string | undefined>((resolve, reject) => {
        challengeCountRef.current += 1;
        challengeRef.current = { id: challengeCountRef.current, resolve, reject };
        setWidgetHeight(DEFAULT_WIDGET_HEIGHT);
        setChallengeId(challengeCountRef.current);
        restartTimeout();
      });
    },
  }), []);

  useEffect(() => () => {
    const challenge = challengeRef.current;
    clearTimeout(challenge?.timeout);
    challengeRef.current = null;
    challenge?.reject(new Error("Closed during the security check"));
  }, []);

  const onMessage = ({ nativeEvent }: WebViewMessageEvent) => {
    if (challengeId === null || challengeRef.current?.id !== challengeId) {
      return;
    }

    let message: TurnstileMessage;
    try {
      message = JSON.parse(nativeEvent.data);
    } catch {
      return;
    }

    switch (message.type) {
      case "token":
        endChallenge()?.resolve(message.token);
        break;
      case "error":
        failChallenge(message.reason);
        break;
      case "interactive":
        setIsInteractive(message.isInteractive);
        if (message.isInteractive) {
          clearTimeout(challengeRef.current.timeout);
        } else {
          restartTimeout();
        }
        break;
      case "height":
        if (message.height > 0) {
          setWidgetHeight(message.height);
        }
        break;
    }
  };

  const source = useMemo(
    () => ({
      html: getTurnstileHtml({
        siteKey: TURNSTILE_SITE_KEY,
        theme: currentTheme.id === "light" ? "light" : "dark",
      }),
      baseUrl: TURNSTILE_BASE_URL,
    }),
    [challengeId],
  );

  if (challengeId === null) {
    return null;
  }

  return (
    <View
      style={[styles.container, !isInteractive && styles.hidden, { height: widgetHeight }]}
      pointerEvents={isInteractive ? "auto" : "none"}
    >
      <WebView
        key={challengeId}
        source={source}
        onMessage={onMessage}
        style={styles.webView}
        originWhitelist={["https://*", "about:*"]}
        javaScriptEnabled
        domStorageEnabled
        thirdPartyCookiesEnabled
        scrollEnabled={false}
        onOpenWindow={({ nativeEvent }) => Linking.openURL(nativeEvent.targetUrl)}
        onError={({ nativeEvent }) => failChallenge(`page failed to load: ${nativeEvent.description}`)}
        onContentProcessDidTerminate={() => failChallenge("WebView was terminated")}
        onRenderProcessGone={() => failChallenge("WebView was terminated")}
      />
    </View>
  );
});
TurnstileCheck.displayName = "TurnstileCheck";

const styles = StyleSheet.create({
  container: {
    alignSelf: "stretch",
    marginBottom: 12,
  },
  hidden: {
    position: "absolute",
    left: 0,
    right: 0,
    opacity: 0,
    zIndex: -1,
  },
  webView: {
    flex: 1,
    backgroundColor: "transparent",
  },
});
