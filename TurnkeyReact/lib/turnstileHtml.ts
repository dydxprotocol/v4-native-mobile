/** What the page below reports to the app. */
export type TurnstileMessage =
  | { type: "token"; token: string }
  | { type: "error"; reason: string }
  // The widget started or stopped waiting for the user
  | { type: "interactive"; isInteractive: boolean }
  | { type: "height"; height: number };

// JSON that is safe inside a <script>
const toScriptValue = (value: string) => JSON.stringify(value).replace(/</g, "\\u003c");

/**
 * A page that runs one Turnstile challenge as soon as it loads, and reports the outcome with
 * ReactNativeWebView.postMessage. Turnstile only runs in a browser, so the app shows it in a
 * WebView.
 */
export const getTurnstileHtml = ({
  siteKey,
  theme,
}: {
  siteKey: string;
  theme: "light" | "dark";
}) => `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no">
<style>html, body { margin: 0; padding: 0; background: transparent; overflow: hidden; }</style>
<script>
  function post(message) {
    window.ReactNativeWebView.postMessage(JSON.stringify(message));
  }
  function fail(reason) {
    post({ type: 'error', reason: String(reason) });
  }
  function onTurnstileLoad() {
    var container = document.getElementById('turnstile');
    new ResizeObserver(function () {
      post({ type: 'height', height: container.offsetHeight });
    }).observe(container);

    try {
      var widgetId = window.turnstile.render(container, {
        sitekey: ${toScriptValue(siteKey)},
        theme: ${toScriptValue(theme)},
        // The full-width widget needs 300px
        size: window.innerWidth < 300 ? 'compact' : 'flexible',
        appearance: 'interaction-only',
        retry: 'never',
        'refresh-expired': 'never',
        'refresh-timeout': 'never',
        'response-field': false,
        callback: function (token) { post({ type: 'token', token: token }); },
        'error-callback': function (code) { fail('challenge failed: ' + code); return true; },
        'timeout-callback': function () { fail('challenge was not solved in time'); },
        'unsupported-callback': function () { fail('WebView is not supported'); },
        'before-interactive-callback': function () { post({ type: 'interactive', isInteractive: true }); },
        'after-interactive-callback': function () { post({ type: 'interactive', isInteractive: false }); }
      });
      if (!widgetId) {
        fail('widget could not be rendered');
      }
    } catch (error) {
      fail(error);
    }
  }
</script>
<script src="https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit&onload=onTurnstileLoad" async defer onerror="fail('script failed to load')"></script>
</head>
<body><div id="turnstile"></div></body>
</html>`;
