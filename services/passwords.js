(function (global) {
  "use strict";

  async function digest(password, salt) {
    if (!crypto.subtle) {
      throw new Error("Seu navegador não oferece criptografia segura nesta origem. Abra o site em localhost ou HTTPS.");
    }

    const encoder = new TextEncoder();
    const key = await crypto.subtle.importKey("raw", encoder.encode(password), "PBKDF2", false, ["deriveBits"]);
    const bits = await crypto.subtle.deriveBits(
      { name: "PBKDF2", salt: encoder.encode(salt), iterations: 180000, hash: "SHA-256" },
      key,
      256
    );
    return Array.from(new Uint8Array(bits), byte => byte.toString(16).padStart(2, "0")).join("");
  }

  global.UOUPasswords = Object.freeze({ digest });
})(window);
