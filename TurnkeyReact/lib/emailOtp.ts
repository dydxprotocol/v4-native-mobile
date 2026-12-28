import { signWithApiKey } from "@turnkey/api-key-stamper";
import { fromDerSignature, generateP256KeyPair } from "@turnkey/crypto";
import { uint8ArrayToHexString } from "@turnkey/encoding";
import { jwtDecode } from "jwt-decode";

export const EMAIL_OTP_LENGTH = 6;

export type OtpVerificationKey = {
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
  publicKey: string;
  clientSignature: ClientSignature;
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

const getLoginMessage = (verificationToken: string, sessionPublicKey: string): string =>
  JSON.stringify({
    login: { publicKey: sessionPublicKey },
    tokenId: getTokenId(verificationToken),
    type: "USAGE_TYPE_LOGIN",
  });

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
    signature: uint8ArrayToHexString(fromDerSignature(derSignature)),
  };
};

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
