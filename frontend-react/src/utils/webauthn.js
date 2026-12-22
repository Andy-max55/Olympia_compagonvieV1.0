/** Utilitaires WebAuthn / Passkeys natifs navigateur (sans dépendance npm externe). */

export function isWebAuthnSupported() {
  return (
    typeof window !== "undefined" &&
    typeof window.PublicKeyCredential !== "undefined" &&
    Boolean(navigator.credentials?.create) &&
    Boolean(navigator.credentials?.get)
  );
}

function formatWebAuthnError(err, mode) {
  const name = err?.name || "";
  if (name === "NotAllowedError" || name === "AbortError") {
    return mode === "login"
      ? "Aucune Passkey trouvée ou connexion annulée sur cet appareil."
      : "Enregistrement de la Passkey annulé ou délai dépassé.";
  }
  if (name === "InvalidStateError") {
    return "Cet appareil possède déjà une Passkey enregistrée pour ce compte.";
  }
  if (name === "SecurityError") {
    return "Les Passkeys ne sont pas disponibles sur cette adresse.";
  }
  if (name === "NotSupportedError") {
    return "Cet appareil ou navigateur ne prend pas en charge cette Passkey.";
  }
  return "Opération biométrique impossible pour le moment.";
}

function base64urlToBuffer(base64url) {
  const normalized = String(base64url).replace(/-/g, "+").replace(/_/g, "/");
  const padLen = (4 - (normalized.length % 4)) % 4;
  const padded = normalized + "=".repeat(padLen);
  const binary = window.atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.buffer;
}

function bufferToBase64url(buffer) {
  const bytes = new Uint8Array(buffer);
  let binary = "";
  for (let i = 0; i < bytes.byteLength; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return window.btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

export async function createPasskeyCredential(options) {
  const publicKey = {
    ...options,
    challenge: base64urlToBuffer(options.challenge),
    user: {
      ...options.user,
      id: base64urlToBuffer(options.user.id),
    },
    excludeCredentials: (options.excludeCredentials ?? []).map((item) => ({
      ...item,
      id: base64urlToBuffer(item.id),
    })),
  };

  let cred;
  try {
    cred = await navigator.credentials.create({ publicKey });
  } catch (err) {
    throw new Error(formatWebAuthnError(err, "register"));
  }
  if (!cred) {
    throw new Error("Enregistrement biométrique annulé.");
  }

  return {
    id: cred.id,
    rawId: bufferToBase64url(cred.rawId),
    type: cred.type,
    response: {
      attestationObject: bufferToBase64url(cred.response.attestationObject),
      clientDataJSON: bufferToBase64url(cred.response.clientDataJSON),
    },
  };
}

export async function getPasskeyAssertion(options) {
  const publicKey = {
    ...options,
    challenge: base64urlToBuffer(options.challenge),
    allowCredentials: (options.allowCredentials ?? []).map((item) => ({
      ...item,
      id: base64urlToBuffer(item.id),
    })),
  };

  let cred;
  try {
    cred = await navigator.credentials.get({ publicKey });
  } catch (err) {
    throw new Error(formatWebAuthnError(err, "login"));
  }
  if (!cred) {
    throw new Error("Authentification biométrique annulée.");
  }

  return {
    id: cred.id,
    rawId: bufferToBase64url(cred.rawId),
    type: cred.type,
    response: {
      authenticatorData: bufferToBase64url(cred.response.authenticatorData),
      clientDataJSON: bufferToBase64url(cred.response.clientDataJSON),
      signature: bufferToBase64url(cred.response.signature),
      userHandle: cred.response.userHandle ? bufferToBase64url(cred.response.userHandle) : null,
    },
  };
}
