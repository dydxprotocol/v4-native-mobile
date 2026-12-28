import React, { forwardRef, useEffect, useImperativeHandle, useMemo, useRef, useState } from "react";
import { Linking, StyleSheet, View } from "react-native";
import { WebView, type WebViewMessageEvent } from "react-native-webview";
import { currentTheme } from "../../rn_style/themes/currentTheme";
import { TURNSTILE_BASE_URL, TURNSTILE_SITE_KEY } from "../lib/constants";
import { getTurnstileHtml, type TurnstileMessage } from "../lib/turnstileHtml";

// How long a challenge may go without an answer, loading included, while it asks nothing of the
// user. One that waits for the user has Turnstile's own timeout.
const CHALLENGE_TIMEOUT_MS = 20_000;

// The height of the standard widget, until the page reports its own
const DEFAULT_WIDGET_HEIGHT = 65;

export type TurnstileHandle = {
  /**
   * Runs the bot check and resolves with a token for one request. The indexer accepts a token
   * once, so every request needs its own.
   *
   * Resolves with undefined if there is no site key or no token could be had. The request is then
   * sent without one: whether to refuse it is the indexer's decision.
   *
   * @throws if this component left the screen meanwhile. There is then no request to send.
   */
  getToken: () => Promise<string | undefined>;
};

type Challenge = {
  id: number;
  resolve: (token: string | undefined) => void;
  reject: (error: Error) => void;
  timeout?: ReturnType<typeof setTimeout>;
};

/**
 * Cloudflare's Turnstile widget. It takes up no room and shows nothing, unless a challenge needs
 * the user to do something. Each challenge gets a WebView of its own, which goes away with it.
 */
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
    // A message can still arrive from a challenge that has ended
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
      // The hostname the token is issued for, which the indexer checks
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
        // The challenge runs in frames that load from about: addresses as well
        originWhitelist={["https://*", "about:*"]}
        javaScriptEnabled
        domStorageEnabled
        thirdPartyCookiesEnabled
        scrollEnabled={false}
        // The widget links to Cloudflare's terms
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
  // Out of the layout but at full size, since a challenge can stall in a WebView without one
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
