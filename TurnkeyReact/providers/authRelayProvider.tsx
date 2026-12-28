import { ReactNode, createContext, useReducer, useRef } from "react";
import { LoginMethod } from "../lib/types";
import {
  User,
} from "@turnkey/sdk-react-native";
import { TurnkeyNativeModule } from "../../TurnkeyModule";
import { DydxTurnkeySession } from "./dydxTurnkeySession";
import { EmbeddedKeyAndNonce } from "../components/useEmbeddedKeyAndNonce";
import { TurnkeyConfigs } from "../sharedConfigs";
import { encryptOtpCodeToBundle, generateP256KeyPair } from "@turnkey/crypto";
import {
  buildOtpLoginBody,
  generateOtpVerificationKey,
  OtpInitResponse,
  OtpVerificationKey,
  OtpVerifyResponse,
} from "../lib/emailOtp";
import { jwtDecode } from 'jwt-decode';
import { decodeBase64 } from "../lib/utils";
import { SharedNativeModule } from "../../SharedNativeModule";

type AuthActionType =
  | { type: "PASSKEY"; payload: User }
  | { type: "INIT_EMAIL_AUTH" }
  | { type: "COMPLETE_EMAIL_AUTH"; payload: User }
  | { type: "INIT_PHONE_AUTH" }
  | { type: "COMPLETE_PHONE_AUTH"; payload: User }
  | { type: "EMAIL_RECOVERY"; payload: User }
  | { type: "WALLET_AUTH"; payload: User }
  | { type: "OAUTH"; payload: User }
  | { type: "LOADING"; payload: LoginMethod | null }
  | { type: "ERROR"; payload: string }
  | { type: "CLEAR_ERROR" };
interface AuthState {
  loading: LoginMethod | null;
  error: string;
  user: User | null;
}

const initialState: AuthState = {
  loading: null,
  error: "",
  user: null,
};

function authReducer(state: AuthState, action: AuthActionType): AuthState {
  switch (action.type) {
    case "LOADING":
      return { ...state, loading: action.payload ? action.payload : null };
    case "ERROR":
      return { ...state, error: action.payload, loading: null };
    case "CLEAR_ERROR":
      return { ...state, error: "" };
    case "INIT_EMAIL_AUTH":
      return { ...state, loading: null, error: "" };
    case "COMPLETE_EMAIL_AUTH":
      return { ...state, user: action.payload, loading: null, error: "" };
    case "INIT_PHONE_AUTH":
      return { ...state, loading: null, error: "" };
    case "COMPLETE_PHONE_AUTH":
      return { ...state, user: action.payload, loading: null, error: "" };
    case "OAUTH":
    case "PASSKEY":
    case "EMAIL_RECOVERY":
    case "WALLET_AUTH":
    case "OAUTH":
      return { ...state, user: action.payload, loading: null, error: "" };
    default:
      return state;
  }
}

export type AppleAuthRequest = {
  encodedResponse: string;
  providerName: string;
  embeddedKeyAndNonce: EmbeddedKeyAndNonce;
  configs: TurnkeyConfigs;
};

export type OAuthRequest = {
  oidcToken: string;
  providerName: string;
  embeddedKeyAndNonce: EmbeddedKeyAndNonce;
  configs: TurnkeyConfigs;
};

export type SendEmailOtpRequest = {
  userEmail: string;
  // The token of a bot check run for this request (see TurnstileCheck)
  turnstileToken?: string;
  configs: TurnkeyConfigs;
};

export type VerifyEmailOtpRequest = {
  otpCode: string;
  configs: TurnkeyConfigs;
};

// One emailed code and what it takes to redeem it. Kept and replaced as a whole, so that a code
// is only ever checked against the request and the key it was issued for.
type EmailOtpAttempt = {
  // Orders the attempts, so that a slow response cannot replace a newer code
  requestId: number;
  otpId: string;
  otpEncryptionTargetBundle: string;
  verificationKey: OtpVerificationKey;
};

// What a completed sign-in returns, whether by OAuth or by email code
type SessionResponse = {
  session?: string;
  salt?: string;
  dydxAddress?: string;
  alreadyExists?: boolean;
};

export type UploadDydxAddressRequest = {
  dydxSession: DydxTurnkeySession;
  dydxAddress: string;
  configs: TurnkeyConfigs;
};

export interface AuthRelayProviderType {
  state: AuthState;
  sendEmailOtp: (params: SendEmailOtpRequest) => Promise<void>;
  verifyEmailOtp: (params: VerifyEmailOtpRequest) => Promise<DydxTurnkeySession>;
  signUpWithPasskey: () => Promise<void>;
  loginWithPasskey: () => Promise<void>;
  loginWithOAuth: (params: OAuthRequest) => Promise<DydxTurnkeySession | undefined>;
  loginWithAppleAuth: (params: AppleAuthRequest) => Promise<DydxTurnkeySession | undefined>;
  clearError: () => void;
  uploadDydxAddress: (params: UploadDydxAddressRequest) => Promise<void>;
}

export const AuthRelayContext = createContext<AuthRelayProviderType>({
  state: initialState,
  sendEmailOtp: async () => Promise.resolve(),
  verifyEmailOtp: async () => Promise.reject(new Error("AuthRelayProvider is missing")),
  signUpWithPasskey: async () => Promise.resolve(),
  loginWithPasskey: async () => Promise.resolve(),
  loginWithOAuth: async () => Promise.resolve(undefined),
  loginWithAppleAuth: async () => Promise.resolve(undefined),
  clearError: () => { },
  uploadDydxAddress: async () => Promise.resolve(),
});

type SendSignInRequestParams = {
  body: string;
  embeddedKeyAndNonce: EmbeddedKeyAndNonce;
  configs: TurnkeyConfigs;
  providerName: string;
  userEmail?: string;
};

type OnboardDydxParams = {
  dydxSession: DydxTurnkeySession;
  salt: string;
  loginMethod: string;
  userEmail?: string;
  dydxAddress?: string;
};

interface AuthRelayProviderProps {
  children: ReactNode;
}

/** POSTs to one of the indexer's Turnkey endpoints and throws the errors it answers with. */
const postTurnkeyRequest = async <T,>(
  configs: TurnkeyConfigs,
  endpoint: string,
  body: string,
): Promise<T> => {
  const res = await fetch(`${configs.backendApiUrl}/v4/turnkey/${endpoint}`, {
    method: "POST",
    headers: {
      'Content-Type': 'application/json',
      'Accept': 'application/json'
    },
    body,
  });
  // What answers may not be the endpoint itself, and then not with JSON either
  const response = await res.json().catch(() => null);

  if (Array.isArray(response?.errors)) {
    // Handle API-reported errors
    const errorMsg = response.errors.map((e: { msg: any; }) => e.msg).join(", ");
    throw new Error(`Backend Error: ${errorMsg}`);
  }

  if (!res.ok || !response) {
    const reason = typeof response?.error === "string" ? response.error : "Request failed";
    throw new Error(`Backend Error: ${reason} (${res.status})`);
  }

  return response;
};

export const AuthRelayProvider: React.FC<AuthRelayProviderProps> = ({
  children,
}) => {
  const [state, dispatch] = useReducer(authReducer, initialState);

  const emailOtpAttemptRef = useRef<EmailOtpAttempt | null>(null);
  const emailOtpRequestCountRef = useRef(0);

  const trackEmailLoginError = (error: any) => {
    SharedNativeModule.trackEvent("TurnkeyLoginError", { "signinMethod": "email", "error": error.message });
    console.error("Error during email sign-in: ", error.message);
  };

  /**
   * Emails the user a code to sign in with. Also what Resend does: the new code takes the place
   * of the last one.
   *
   * @throws if no code was sent. A code sent earlier can then still be entered.
   */
  const sendEmailOtp = async ({
    userEmail,
    turnstileToken,
    configs,
  }: SendEmailOtpRequest) => {
    emailOtpRequestCountRef.current += 1;
    const requestId = emailOtpRequestCountRef.current;

    try {
      const verificationKey = generateOtpVerificationKey();
      const { otpId, otpEncryptionTargetBundle } = await postTurnkeyRequest<OtpInitResponse>(
        configs,
        "otp/init",
        JSON.stringify({ userEmail, ...(turnstileToken ? { turnstileToken } : {}) }),
      );
      if (!otpId || !otpEncryptionTargetBundle) {
        throw new Error("No email code was issued");
      }

      if (requestId > (emailOtpAttemptRef.current?.requestId ?? 0)) {
        emailOtpAttemptRef.current = {
          requestId,
          otpId,
          otpEncryptionTargetBundle,
          verificationKey,
        };
      }
    } catch (error: any) {
      trackEmailLoginError(error);
      throw error;
    }
  };

  /**
   * Checks the code the user entered and signs them in with it. The code goes to the backend
   * encrypted to Turnkey, which alone can read it.
   *
   * @throws if the code is not accepted or the sign-in that follows fails.
   */
  const verifyEmailOtp = async ({
    otpCode,
    configs,
  }: VerifyEmailOtpRequest): Promise<DydxTurnkeySession> => {
    try {
      const attempt = emailOtpAttemptRef.current;
      if (!attempt) {
        throw new Error("No email code to verify");
      }

      const encryptedOtpBundle = await encryptOtpCodeToBundle(
        otpCode,
        attempt.otpEncryptionTargetBundle,
        attempt.verificationKey.publicKey,
      );
      const { verificationToken, userExists, email } = await postTurnkeyRequest<OtpVerifyResponse>(
        configs,
        "otp/verify",
        JSON.stringify({ otpId: attempt.otpId, encryptedOtpBundle }),
      );
      if (!verificationToken || !email) {
        throw new Error("No verification token provided in response");
      }

      const sessionKey = generateP256KeyPair();
      const loginBody = await buildOtpLoginBody({
        verificationToken,
        userExists: userExists === true,
        email,
        sessionPublicKey: sessionKey.publicKey,
        verificationKey: attempt.verificationKey,
      });
      const response = await postTurnkeyRequest<SessionResponse>(
        configs,
        "otp/login",
        JSON.stringify(loginBody),
      );

      return await handleSessionResponse(response, sessionKey.privateKey, configs, "email", email);
    } catch (error: any) {
      trackEmailLoginError(error);
      throw error;
    }
  };

  // User will be prompted once for passkey creation then will leverage an api key session to have a smooth "one tap" login experience
  const signUpWithPasskey = async () => {
    console.debug("signUpWithPasskey called");
  };

  const loginWithPasskey = async () => {
    console.debug("loginWithPasskey called");
  };

  const loginWithAppleAuth = async ({
    encodedResponse,
    providerName,
    embeddedKeyAndNonce,
    configs,
  }: AppleAuthRequest): Promise<DydxTurnkeySession | undefined> => {
    dispatch({ type: "LOADING", payload: LoginMethod.OAuth });
    try {
      const response = decodeBase64(encodedResponse)
      const result = await handleSessionResponse(response, embeddedKeyAndNonce.privateKey!, configs, providerName, undefined);
      return Promise.resolve(result);
    } catch (error: any) {
      SharedNativeModule.trackEvent("TurnkeyLoginError", { "signinMethod": providerName, "error": error.message });
      console.error("Error during sign-in: ", error, error.message);
      dispatch({ type: "ERROR", payload: error.message });
    } finally {
      dispatch({ type: "LOADING", payload: null });
    }
  }

  const loginWithOAuth = async ({
    oidcToken,
    providerName,
    embeddedKeyAndNonce,
    configs,
  }: OAuthRequest): Promise<DydxTurnkeySession | undefined> => {
    type GoogleIdTokenPayload = {
      email?: string;
      email_verified?: boolean;
    };
    const decoded = jwtDecode<GoogleIdTokenPayload>(oidcToken);

    const inputBody = {
      "signinMethod": "social",
      "targetPublicKey": embeddedKeyAndNonce.targetPublicKey,
      "provider": providerName,
      "oidcToken": oidcToken,
      "userEmail": decoded.email,
    };

    const result = await sendSignInRequest({
      body: JSON.stringify(inputBody),
      embeddedKeyAndNonce,
      configs,
      providerName,
      userEmail: decoded.email
    });
    return Promise.resolve(result);
  };

  const sendSignInRequest = async ({
    body,
    embeddedKeyAndNonce,
    configs,
    providerName,
    userEmail,
  }: SendSignInRequestParams): Promise<DydxTurnkeySession | undefined>  => {
    dispatch({ type: "LOADING", payload: LoginMethod.OAuth });
    try {
      const response = await postTurnkeyRequest<SessionResponse>(configs, "signin", body);
      const result = await handleSessionResponse(response, embeddedKeyAndNonce.privateKey!, configs, providerName, userEmail);
      return Promise.resolve(result);
    } catch (error: any) {
      SharedNativeModule.trackEvent("TurnkeyLoginError", { "signinMethod": providerName, "error": error.message });
      console.error("Error during sign-in: ", error, error.message);
      dispatch({ type: "ERROR", payload: error.message });
    } finally {
      dispatch({ type: "LOADING", payload: null });
    }
  }

  /**
   * Finishes a sign-in from the session the backend returned for it, which is the same whether
   * the user signed in with OAuth or with an emailed code.
   *
   * @param privateKey the private key of the public key the session was issued to
   */
  const handleSessionResponse = async (
    response: SessionResponse,
    privateKey: string,
    configs: TurnkeyConfigs,
    loginMethod: string,
    userEmail?: string,
  ): Promise<DydxTurnkeySession> => {
    const salt = response.salt;
    if (!salt) {
      const alreadyExists = response.alreadyExists;
      if (alreadyExists) {
        throw new Error(await SharedNativeModule.localize("ERRORS.TURNKEY_ONBOARDING.USER_ALREADY_HAS_TURNKEY"));
      }
      throw new Error("No salt provided in response");
    }
    const session = response.session;
    if (!session) {
      throw new Error("No session provided in response");
    }

    const dydxSession = DydxTurnkeySession.createFromSession(
      privateKey,
      session,
      configs
    );

    const dydxAddress = response.dydxAddress;

    await onboardDydx({ dydxSession, salt, loginMethod, userEmail, dydxAddress});
    return Promise.resolve(dydxSession);
  }

  const onboardDydx = async ({
    dydxSession,
    salt,
    loginMethod,
    userEmail,
    dydxAddress,
  }: OnboardDydxParams) => {
    const accounts = await dydxSession.loadWalletAccounts();

    // get the eth account
    const ethAccount = accounts.accounts.find((account) => account.addressFormat === "ADDRESS_FORMAT_ETHEREUM");
    if (!ethAccount) {
      throw new Error("No Ethereum account found in wallet accounts");
    }
    // get the solana account
    const solanaAccount = accounts.accounts.find((account) => account.addressFormat === "ADDRESS_FORMAT_SOLANA");
    if (!solanaAccount) {
      throw new Error("No Solana account found in wallet accounts");
    }

    const signed = await dydxSession.signOnboardingMessage(ethAccount.address, salt);

    // get the wallet mnemonics
    const walletId = ethAccount.walletId;
    const mnemonics = await dydxSession.exportWallet(walletId);
    if (!mnemonics) {
      throw new Error("Unable to export wallet mnemonics");
    }

    SharedNativeModule.trackEvent("TurnkeyLoginCompleted", { "signinMethod": loginMethod });

    TurnkeyNativeModule.onAuthCompleted(
      signed,
      ethAccount.address,
      solanaAccount.address,
      mnemonics,
      loginMethod,
      userEmail,
      dydxAddress
    );
  };

  const clearError = () => {
    dispatch({ type: "CLEAR_ERROR" });
  };

  const uploadDydxAddress = async ({
    dydxSession,
    dydxAddress,
    configs,
  }: UploadDydxAddressRequest) => {
    const session = dydxSession;

    if (session == undefined) {
      throw new Error("No active session found");
    }
    const accounts = await session.loadWalletAccounts();

    // get the eth account
    const ethAccount = accounts.accounts.find((account) => account.addressFormat === "ADDRESS_FORMAT_ETHEREUM");
    if (!ethAccount) {
      throw new Error("No Ethereum account found in wallet accounts");
    }

    const signature = await session.signUploadAddressMessage(ethAccount.address, dydxAddress);

    const headers = {
      'Content-Type': 'application/json',
      Accept: 'application/json',
    }
    const body = JSON.stringify({
      dydxAddress,
      signature
    });

    try {
      const response = await fetch(`${configs.backendApiUrl}/v4/turnkey/uploadAddress`, {
        method: "POST",
        headers: headers,
        body: body,
      }).then((res) => res.json());

      if (response.errors && Array.isArray(response.errors)) {
        // Handle API-reported errors
        const errorMsg = response.errors.map((e: { msg: any; }) => e.msg).join(", ");
        throw new Error(`Backend Error: ${errorMsg}`);
      }

      // TODO(turnkey): handle policy returned in response

    } catch (error: any) {
      SharedNativeModule.trackEvent("UploadAddressError", { dydxAddress, "error": error.message });
      console.error("Error during sign-in: ", error, error.message);
      dispatch({ type: "ERROR", payload: error.message });
      throw error;
    } finally {
      dispatch({ type: "LOADING", payload: null });
    }
  }

  return (
    <AuthRelayContext.Provider
      value={{
        state,
        sendEmailOtp,
        verifyEmailOtp,
        signUpWithPasskey,
        loginWithPasskey,
        loginWithOAuth,
        loginWithAppleAuth,
        clearError,
        uploadDydxAddress
      }}
    >
      {children}
    </AuthRelayContext.Provider>
  );
};
