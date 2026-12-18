import { describe, expect, test } from "bun:test";
import {
  canonicalMessage,
  generateKeypair,
  signPayload,
  verifySignature,
} from "@/lib/swarm-crypto";

describe("Ed25519 envelope signing", () => {
  test("verifies a signature it produced", () => {
    const keypair = generateKeypair();
    const body = JSON.stringify({ jsonrpc: "2.0", method: "generate_risk_matrix", id: "req-1" });
    const timestamp = Math.floor(Date.now() / 1000);
    const signature = signPayload(keypair.secretKeyB64, canonicalMessage(timestamp, body));

    expect(verifySignature(keypair.publicKeyB64, canonicalMessage(timestamp, body), signature)).toBe(true);
  });

  test("rejects a tampered body", () => {
    const keypair = generateKeypair();
    const body = JSON.stringify({ id: "req-1", amount: 1 });
    const timestamp = Math.floor(Date.now() / 1000);
    const signature = signPayload(keypair.secretKeyB64, canonicalMessage(timestamp, body));
    const tampered = JSON.stringify({ id: "req-1", amount: 999999 });

    expect(verifySignature(keypair.publicKeyB64, canonicalMessage(timestamp, tampered), signature)).toBe(false);
  });

  test("rejects a tampered timestamp", () => {
    const keypair = generateKeypair();
    const body = JSON.stringify({ id: "req-2" });
    const timestamp = Math.floor(Date.now() / 1000);
    const signature = signPayload(keypair.secretKeyB64, canonicalMessage(timestamp, body));

    expect(verifySignature(keypair.publicKeyB64, canonicalMessage(timestamp + 1, body), signature)).toBe(false);
  });

  test("rejects another enclave's key", () => {
    const alice = generateKeypair();
    const mallory = generateKeypair();
    const body = JSON.stringify({ id: "req-3" });
    const timestamp = Math.floor(Date.now() / 1000);
    const signature = signPayload(mallory.secretKeyB64, canonicalMessage(timestamp, body));

    expect(verifySignature(alice.publicKeyB64, canonicalMessage(timestamp, body), signature)).toBe(false);
  });

  test("returns false rather than throwing on garbage", () => {
    expect(verifySignature("not-base64!!", "msg", "sig")).toBe(false);
  });

  test("canonical message binds timestamp and body", () => {
    expect(canonicalMessage(42, "{}")).toBe("42.{}");
  });
});
