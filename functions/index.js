"use strict";

const crypto = require("node:crypto");
const { onCall, HttpsError } = require("firebase-functions/v2/https");
const { defineSecret } = require("firebase-functions/params");
const { initializeApp } = require("firebase-admin/app");
const { getAuth } = require("firebase-admin/auth");
const { getDatabase } = require("firebase-admin/database");

initializeApp({ databaseURL: "https://blacknode-f3630-default-rtdb.asia-southeast1.firebasedatabase.app" });

const developerClaimCode = defineSecret("DEVELOPER_CLAIM_CODE");
const db = getDatabase();

function safeEqual(a, b) {
  const left = Buffer.from(String(a), "utf8");
  const right = Buffer.from(String(b), "utf8");
  return left.length === right.length && crypto.timingSafeEqual(left, right);
}

function requireDeveloper(request) {
  if (!request.auth || request.auth.token.developer !== true) {
    throw new HttpsError("permission-denied", "Developer Verified diperlukan.");
  }
}

exports.claimDeveloper = onCall(
  { secrets: [developerClaimCode], maxInstances: 2 },
  async (request) => {
    if (!request.auth) {
      throw new HttpsError("unauthenticated", "Masuk ke akun BlackNode terlebih dahulu.");
    }

    const supplied = String(request.data && request.data.code || "");
    const expected = developerClaimCode.value();
    if (!supplied || !safeEqual(supplied, expected)) {
      throw new HttpsError("permission-denied", "Developer Code tidak valid.");
    }

    const uid = request.auth.uid;
    const claimRef = db.ref("system/developerClaim/claimedUid");
    const result = await claimRef.transaction((current) => {
      if (current === null || current === uid) return uid;
      return;
    }, undefined, false);

    if (!result.committed || result.snapshot.val() !== uid) {
      throw new HttpsError("already-exists", "Developer Code sudah digunakan oleh akun lain.");
    }

    const user = await getAuth().getUser(uid);
    await getAuth().setCustomUserClaims(uid, {
      ...(user.customClaims || {}),
      developer: true
    });
    await db.ref("players/" + uid).update({ developerVerified: true });

    return { ok: true, message: "Developer Verified berhasil diaktifkan. Silakan masuk ulang." };
  }
);

exports.developerStatus = onCall(async (request) => {
  if (!request.auth) {
    throw new HttpsError("unauthenticated", "Masuk terlebih dahulu.");
  }
  return {
    developer: request.auth.token.developer === true
  };
});

exports.setDeveloperAnnouncement = onCall(async (request) => {
  requireDeveloper(request);
  const message = String(request.data && request.data.message || "").trim().slice(0, 240);
  await db.ref("system/developerAnnouncement").set({
    message,
    updatedAt: Date.now(),
    updatedBy: request.auth.uid
  });
  return { ok: true };
});
