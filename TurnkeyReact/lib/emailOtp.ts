import { signWithApiKey } from "@turnkey/api-key-stamper";
import { fromDerSignature, generateP256KeyPair } from "@turnkey/crypto";
import { uint8ArrayToHexString } from "@turnkey/encoding";
import { jwtDecode } from "jwt-decode";

// Sign-in codes are digits only and of this length, as the indexer is configured to send them
// (TURNKEY_OTP_LENGTH and TURNKEY_OTP_ALPHANUMERIC in comlink).
export const EMAIL_OTP_LENGTH = 6;

/**
 * The key an emailed code is verified against. Turnkey ties the token it issues for a correct
 * code to the public key, and accepts that token only alongside a signature from the private key.
 */
export type OtpVerificationKey = {
  // Compressed P-256 point, hex
  publicKey: string;
  privateKey: string;
};

export type OtpInitResponse = {
  otpId?: string;
  otpEncryptionTargetBundle?: string;
};

export type OtpVerifyResponse = {
  verificationToken?: string;
  userExists?: boolean;
  // The address the code was sent to, as the backend stores it
  email?: string;
};

export type ClientSignature = {
  scheme: "CLIENT_SIGNATURE_SCHEME_API_P256";
  publicKey: string;
  message: string;
  signature: string;
};

export type OtpLoginBody = {
  verificationToken: string;
  // The key the session is issued to
  publicKey: string;
  clientSignature: ClientSignature;
  // Needed only when the email has no account yet, to approve creating one
  signupClientSignature?: ClientSignature;
};

export const generateOtpVerificationKey = (): OtpVerificationKey => {
  const { publicKey, privateKey } = generateP256KeyPair();
  return { publicKey, privateKey };
};

const getTokenId = (verificationToken: string): string => {
  const { id } = jwtDecode<{ id?: string }>(verificationToken);
  if (!id) {
    throw new Error("Invalid verification token: missing id");
  }
  return id;
};

// Turnkey checks these two messages to the letter, so the order of the fields matters. They are
// the same as in v4-web (src/lib/turnkey/emailOtp.ts).

const getLoginMessage = (verificationToken: string, sessionPublicKey: string): string =>
  JSON.stringify({
    login: { publicKey: sessionPublicKey },
    tokenId: getTokenId(verificationToken),
    type: "USAGE_TYPE_LOGIN",
  });

// The empty lists are part of what is signed: the backend creates the user with exactly these.
const getSignupMessage = (verificationToken: string, email: string): string =>
  JSON.stringify({
    signupV2: { apiKeys: [], authenticators: [], oauthProviders: [], email },
    tokenId: getTokenId(verificationToken),
    type: "USAGE_TYPE_SIGNUP",
  });

const signClientMessage = async (
  verificationKey: OtpVerificationKey,
  message: string,
): Promise<ClientSignature> => {
  const derSignature = await signWithApiKey({
    content: message,
    publicKey: verificationKey.publicKey,
    privateKey: verificationKey.privateKey,
  });

  return {
    scheme: "CLIENT_SIGNATURE_SCHEME_API_P256",
    publicKey: verificationKey.publicKey,
    message,
    // Turnkey takes r and s side by side here, 64 bytes, rather than the DER it takes for the
    // stamps on requests.
    signature: uint8ArrayToHexString(fromDerSignature(derSignature)),
  };
};

/**
 * Builds the request that turns a verified code into a session, POST /v4/turnkey/otp/login.
 *
 * @param email the address as /otp/verify returned it, not as the user typed it. The signature
 * that approves creating an account covers it, so it has to match what the backend uses.
 * @param sessionPublicKey the key the session is issued to, compressed.
 */
export const buildOtpLoginBody = async ({
  verificationToken,
  userExists,
  email,
  sessionPublicKey,
  verificationKey,
}: {
  verificationToken: string;
  userExists: boolean;
  email: string;
  sessionPublicKey: string;
  verificationKey: OtpVerificationKey;
}): Promise<OtpLoginBody> => {
  const clientSignature = await signClientMessage(
    verificationKey,
    getLoginMessage(verificationToken, sessionPublicKey),
  );

  if (userExists) {
    return { verificationToken, publicKey: sessionPublicKey, clientSignature };
  }

  const signupClientSignature = await signClientMessage(
    verificationKey,
    getSignupMessage(verificationToken, email),
  );

  return { verificationToken, publicKey: sessionPublicKey, clientSignature, signupClientSignature };
};
