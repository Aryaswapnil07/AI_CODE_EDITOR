import { createHash, createSign, generateKeyPairSync } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  decryptSensitiveSecret,
  encryptSensitiveSecret,
  verifySameOrigin,
} from "@/lib/cryptoSecrets";
import {
  evaluatePasswordStrength,
  validateUsername,
} from "@/lib/passwordStrength";
import {
  buildOtpAuthUri,
  generateRecoveryCodes,
  generateTotpCode,
  generateTotpSecret,
  verifyTotpCode,
} from "@/lib/totp";
import {
  verifyWebAuthnAssertion,
  verifyWebAuthnRegistration,
} from "@/lib/webauthn";

function cborBytes(buf: Buffer): Buffer {
  if (buf.length < 24) {
    return Buffer.concat([Buffer.from([0x40 | buf.length]), buf]);
  }
  return Buffer.concat([Buffer.from([0x58, buf.length]), buf]);
}

function cborText(str: string): Buffer {
  const b = Buffer.from(str, "utf8");
  return Buffer.concat([Buffer.from([0x60 | b.length]), b]);
}

function cborInt(n: number): Buffer {
  if (n >= 0 && n < 24) return Buffer.from([n]);
  if (n < 0 && -1 - n < 24) return Buffer.from([0x20 | (-1 - n)]);
  throw new Error("Unsupported test int");
}

describe("authentication & security ecosystem", () => {
  it("enforces password strength and username validation rules", () => {
    expect(evaluatePasswordStrength("12345678", "ada@example.com").valid).toBe(false);
    expect(evaluatePasswordStrength("adaSecret1", "ada@example.com").feedback.length).toBeGreaterThan(0);
    const strong = evaluatePasswordStrength("C0mpiler!Vault#99", "ada@example.com");
    expect(strong.valid).toBe(true);
    expect(strong.score).toBeGreaterThanOrEqual(3);

    expect(validateUsername("settings").valid).toBe(false);
    expect(validateUsername("a!").valid).toBe(false);
    expect(validateUsername("Ada_Dev07")).toEqual({
      valid: true,
      normalized: "ada_dev07",
    });
  });

  it("encrypts/decrypts TOTP secrets with AES-256-GCM and verifies RFC 6238 codes", () => {
    const secret = generateTotpSecret();
    const cipher = encryptSensitiveSecret(secret);
    expect(cipher).not.toContain(secret);
    expect(decryptSensitiveSecret(cipher)).toBe(secret);
    expect(() => decryptSensitiveSecret(`${cipher}tamper`)).toThrow();

    const now = 1_750_000_000_000;
    const code = generateTotpCode(secret, now);
    expect(code).toMatch(/^\d{6}$/);
    expect(verifyTotpCode(secret, code, now)).toBe(true);
    expect(verifyTotpCode(secret, "000000", now + 90_000)).toBe(false);

    const uri = buildOtpAuthUri({ secret, email: "ada@example.com" });
    expect(uri).toContain("otpauth://totp/");
    expect(uri).toContain(`secret=${secret}`);

    const codes = generateRecoveryCodes(8);
    expect(codes).toHaveLength(8);
    expect(new Set(codes.map((c) => c.plain)).size).toBe(8);
  });

  it("enforces same-origin CSRF check on mutating requests", () => {
    const validReq = new Request("https://ide.example.com/api/auth/login", {
      method: "POST",
      headers: {
        host: "ide.example.com",
        origin: "https://ide.example.com",
      },
    });
    expect(verifySameOrigin(validReq)).toBe(true);

    const evilReq = new Request("https://ide.example.com/api/auth/login", {
      method: "POST",
      headers: {
        host: "ide.example.com",
        origin: "https://evil.attacker.example",
      },
    });
    expect(verifySameOrigin(evilReq)).toBe(false);
  });

  it("cryptographically verifies WebAuthn P-256 registration and assertion signatures", () => {
    const { publicKey, privateKey } = generateKeyPairSync("ec", {
      namedCurve: "P-256",
    });
    const jwk = publicKey.export({ format: "jwk" }) as { x: string; y: string };
    const xBuf = Buffer.from(jwk.x, "base64url");
    const yBuf = Buffer.from(jwk.y, "base64url");

    // COSE EC2 P-256 map: {1: 2, 3: -7, -1: 1, -2: x, -3: y}
    const coseKey = Buffer.concat([
      Buffer.from([0xa5]),
      cborInt(1),
      cborInt(2),
      cborInt(3),
      cborInt(-7),
      cborInt(-1),
      cborInt(1),
      cborInt(-2),
      cborBytes(xBuf),
      cborInt(-3),
      cborBytes(yBuf),
    ]);

    const rpId = "ide.example.com";
    const origin = "https://ide.example.com";
    const challenge = "test-webauthn-challenge-12345";
    const credId = Buffer.from("cred-id-bytes-01");
    const rpHash = createHash("sha256").update(rpId).digest();
    const flags = Buffer.from([0x41]); // UP + AT
    const counterBuf = Buffer.alloc(4);
    counterBuf.writeUInt32BE(1);
    const aaguid = Buffer.alloc(16);
    const credLen = Buffer.alloc(2);
    credLen.writeUInt16BE(credId.length);

    const authData = Buffer.concat([
      rpHash,
      flags,
      counterBuf,
      aaguid,
      credLen,
      credId,
      coseKey,
    ]);
    const attObj = Buffer.concat([
      Buffer.from([0xa1]),
      cborText("authData"),
      cborBytes(authData),
    ]);
    const regClientData = Buffer.from(
      JSON.stringify({ type: "webauthn.create", challenge, origin })
    ).toString("base64url");

    const reg = verifyWebAuthnRegistration({
      clientDataJSON: regClientData,
      attestationObject: attObj.toString("base64url"),
      expectedChallenge: challenge,
      expectedOrigin: origin,
      expectedRpId: rpId,
    });
    expect(reg.credentialId).toBe(credId.toString("base64url"));
    expect(reg.algorithm).toBe(-7);

    // Assertion test
    const authChallenge = "login-challenge-67890";
    const authClientBuf = Buffer.from(
      JSON.stringify({
        type: "webauthn.get",
        challenge: authChallenge,
        origin,
      })
    );
    const assertCounter = Buffer.alloc(4);
    assertCounter.writeUInt32BE(2);
    const assertAuthData = Buffer.concat([rpHash, Buffer.from([0x01]), assertCounter]);
    const signedPayload = Buffer.concat([
      assertAuthData,
      createHash("sha256").update(authClientBuf).digest(),
    ]);
    const signer = createSign("SHA256");
    signer.update(signedPayload);
    const sig = signer.sign(privateKey);

    const asserted = verifyWebAuthnAssertion({
      clientDataJSON: authClientBuf.toString("base64url"),
      authenticatorData: assertAuthData.toString("base64url"),
      signature: sig.toString("base64url"),
      expectedChallenge: authChallenge,
      expectedOrigin: origin,
      expectedRpId: rpId,
      storedPublicKeySpki: reg.publicKeySpki,
      previousCounter: 1,
    });
    expect(asserted.verified).toBe(true);
    expect(asserted.counter).toBe(2);

    // Reject counter regression (cloned key check)
    expect(() =>
      verifyWebAuthnAssertion({
        clientDataJSON: authClientBuf.toString("base64url"),
        authenticatorData: assertAuthData.toString("base64url"),
        signature: sig.toString("base64url"),
        expectedChallenge: authChallenge,
        expectedOrigin: origin,
        expectedRpId: rpId,
        storedPublicKeySpki: reg.publicKeySpki,
        previousCounter: 5,
      })
    ).toThrow(/regression/i);
  });
});
