import { createHash, createPublicKey, createVerify } from "node:crypto";

type CborValue =
  | number
  | string
  | Buffer
  | CborValue[]
  | Map<number | string, CborValue>
  | boolean
  | null;

function readUint(buf: Buffer, offset: number, info: number): [number, number] {
  if (info < 24) return [info, offset];
  if (info === 24) return [buf.readUInt8(offset), offset + 1];
  if (info === 25) return [buf.readUInt16BE(offset), offset + 2];
  if (info === 26) return [buf.readUInt32BE(offset), offset + 4];
  throw new Error("Unsupported CBOR integer width");
}

function decodeCborValue(buf: Buffer, offset = 0): [CborValue, number] {
  if (offset >= buf.length) throw new Error("Unexpected end of CBOR input");
  const initial = buf.readUInt8(offset++);
  const major = initial >> 5;
  const info = initial & 0x1f;

  if (major === 0) {
    const [val, next] = readUint(buf, offset, info);
    return [val, next];
  }
  if (major === 1) {
    const [val, next] = readUint(buf, offset, info);
    return [-1 - val, next];
  }
  if (major === 2) {
    const [len, next] = readUint(buf, offset, info);
    return [buf.subarray(next, next + len), next + len];
  }
  if (major === 3) {
    const [len, next] = readUint(buf, offset, info);
    return [buf.subarray(next, next + len).toString("utf8"), next + len];
  }
  if (major === 4) {
    const [len, start] = readUint(buf, offset, info);
    const arr: CborValue[] = [];
    let cur = start;
    for (let i = 0; i < len; i++) {
      const [item, next] = decodeCborValue(buf, cur);
      arr.push(item);
      cur = next;
    }
    return [arr, cur];
  }
  if (major === 5) {
    const [len, start] = readUint(buf, offset, info);
    const map = new Map<number | string, CborValue>();
    let cur = start;
    for (let i = 0; i < len; i++) {
      const [k, afterKey] = decodeCborValue(buf, cur);
      const [v, afterVal] = decodeCborValue(buf, afterKey);
      if (typeof k === "number" || typeof k === "string") {
        map.set(k, v);
      }
      cur = afterVal;
    }
    return [map, cur];
  }
  if (major === 7) {
    if (info === 20) return [false, offset];
    if (info === 21) return [true, offset];
    if (info === 22 || info === 23) return [null, offset];
  }
  throw new Error(`Unsupported CBOR major type ${major}`);
}

function sha256Buf(data: Buffer | string): Buffer {
  return createHash("sha256").update(data).digest();
}

function coseMapToSpkiDer(coseMap: Map<number | string, CborValue>): {
  spkiBase64Url: string;
  algorithm: number;
} {
  const kty = coseMap.get(1);
  const alg = Number(coseMap.get(3) ?? -7);

  // ES256 (EC P-256)
  if (kty === 2) {
    const x = coseMap.get(-2);
    const y = coseMap.get(-3);
    if (!Buffer.isBuffer(x) || !Buffer.isBuffer(y)) {
      throw new Error("Invalid EC COSE key coordinates");
    }
    const keyObj = createPublicKey({
      key: {
        kty: "EC",
        crv: "P-256",
        x: x.toString("base64url"),
        y: y.toString("base64url"),
      },
      format: "jwk",
    });
    const spki = keyObj.export({ type: "spki", format: "der" });
    return { spkiBase64Url: spki.toString("base64url"), algorithm: alg };
  }

  // RS256 (RSA)
  if (kty === 3) {
    const n = coseMap.get(-1);
    const e = coseMap.get(-2);
    if (!Buffer.isBuffer(n) || !Buffer.isBuffer(e)) {
      throw new Error("Invalid RSA COSE key parameters");
    }
    const keyObj = createPublicKey({
      key: {
        kty: "RSA",
        n: n.toString("base64url"),
        e: e.toString("base64url"),
      },
      format: "jwk",
    });
    const spki = keyObj.export({ type: "spki", format: "der" });
    return { spkiBase64Url: spki.toString("base64url"), algorithm: alg };
  }

  throw new Error(`Unsupported COSE key type: ${String(kty)}`);
}

export function verifyWebAuthnRegistration(params: {
  clientDataJSON: string;
  attestationObject: string;
  expectedChallenge: string;
  expectedOrigin: string;
  expectedRpId: string;
}): {
  credentialId: string;
  publicKeySpki: string;
  algorithm: number;
  counter: number;
  backedUp: boolean;
} {
  const clientBuf = Buffer.from(params.clientDataJSON, "base64url");
  const clientData = JSON.parse(clientBuf.toString("utf8")) as {
    type?: string;
    challenge?: string;
    origin?: string;
  };

  if (clientData.type !== "webauthn.create") {
    throw new Error("Invalid WebAuthn clientData type");
  }
  if (clientData.challenge !== params.expectedChallenge) {
    throw new Error("WebAuthn challenge mismatch");
  }
  if (clientData.origin !== params.expectedOrigin) {
    throw new Error("WebAuthn origin mismatch");
  }

  const attBuf = Buffer.from(params.attestationObject, "base64url");
  const [attDecoded] = decodeCborValue(attBuf, 0);
  if (!(attDecoded instanceof Map)) {
    throw new Error("Invalid attestationObject CBOR map");
  }

  const authData = attDecoded.get("authData");
  if (!Buffer.isBuffer(authData) || authData.length < 55) {
    throw new Error("Invalid authenticatorData length");
  }

  const rpIdHash = authData.subarray(0, 32);
  if (!rpIdHash.equals(sha256Buf(params.expectedRpId))) {
    throw new Error("WebAuthn RP ID hash mismatch");
  }

  const flags = authData.readUInt8(32);
  const userPresent = (flags & 0x01) !== 0;
  const attestedDataIncluded = (flags & 0x40) !== 0;
  const backedUp = (flags & 0x10) !== 0;
  if (!userPresent || !attestedDataIncluded) {
    throw new Error("Authenticator failed user presence or credential flags");
  }

  const counter = authData.readUInt32BE(33);
  const credIdLen = authData.readUInt16BE(53);
  const credIdEnd = 55 + credIdLen;
  if (authData.length <= credIdEnd) {
    throw new Error("Truncated WebAuthn attested credential");
  }

  const credentialId = authData.subarray(55, credIdEnd).toString("base64url");
  const [coseDecoded] = decodeCborValue(authData.subarray(credIdEnd), 0);
  if (!(coseDecoded instanceof Map)) {
    throw new Error("Invalid COSE public key format");
  }

  const { spkiBase64Url, algorithm } = coseMapToSpkiDer(coseDecoded);

  return {
    credentialId,
    publicKeySpki: spkiBase64Url,
    algorithm,
    counter,
    backedUp,
  };
}

export function verifyWebAuthnAssertion(params: {
  clientDataJSON: string;
  authenticatorData: string;
  signature: string;
  expectedChallenge: string;
  expectedOrigin: string;
  expectedRpId: string;
  storedPublicKeySpki: string;
  previousCounter: number;
}): { counter: number; verified: boolean } {
  const clientBuf = Buffer.from(params.clientDataJSON, "base64url");
  const clientData = JSON.parse(clientBuf.toString("utf8")) as {
    type?: string;
    challenge?: string;
    origin?: string;
  };

  if (clientData.type !== "webauthn.get") {
    throw new Error("Invalid WebAuthn assertion type");
  }
  if (clientData.challenge !== params.expectedChallenge) {
    throw new Error("WebAuthn assertion challenge mismatch");
  }
  if (clientData.origin !== params.expectedOrigin) {
    throw new Error("WebAuthn assertion origin mismatch");
  }

  const authBuf = Buffer.from(params.authenticatorData, "base64url");
  if (authBuf.length < 37) {
    throw new Error("Invalid authenticatorData length");
  }

  const rpIdHash = authBuf.subarray(0, 32);
  if (!rpIdHash.equals(sha256Buf(params.expectedRpId))) {
    throw new Error("WebAuthn RP ID hash mismatch");
  }

  const flags = authBuf.readUInt8(32);
  if ((flags & 0x01) === 0) {
    throw new Error("User presence flag missing");
  }

  const counter = authBuf.readUInt32BE(33);
  if (
    params.previousCounter > 0 &&
    counter > 0 &&
    counter <= params.previousCounter
  ) {
    throw new Error("Passkey signature counter regression detected");
  }

  const clientHash = sha256Buf(clientBuf);
  const signedPayload = Buffer.concat([authBuf, clientHash]);
  const publicKey = createPublicKey({
    key: Buffer.from(params.storedPublicKeySpki, "base64url"),
    format: "der",
    type: "spki",
  });

  const verifier = createVerify("SHA256");
  verifier.update(signedPayload);
  const valid = verifier.verify(
    publicKey,
    Buffer.from(params.signature, "base64url")
  );
  if (!valid) {
    throw new Error("Passkey signature verification failed");
  }

  return { counter, verified: true };
}
