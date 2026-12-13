import CryptoJS from "crypto-js";

export function encryptPayload(payload, password) {
  const plain = JSON.stringify(payload);
  const ciphertext = CryptoJS.AES.encrypt(plain, password).toString();
  return ciphertext;
}

export function decryptPayload(ciphertext, password) {
  const bytes = CryptoJS.AES.decrypt(ciphertext, password);
  const decrypted = bytes.toString(CryptoJS.enc.Utf8);
  if (!decrypted) throw new Error("Decryption failed");
  return JSON.parse(decrypted);
}
