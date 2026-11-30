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


// Redeem codes: server-generated, limited-use, and one redemption per player.
const redeemReward = 100;
exports.createRedeemCode = onCall(async (request) => {
  requireDeveloper(request);
  const code = "BN-" + crypto.randomBytes(6).toString("hex").toUpperCase();
  const key = crypto.createHash("sha256").update(code).digest("hex");
  const now = Date.now();
  await db.ref("redeemCodes/" + key).set({
    reward: redeemReward,
    maxUses: 100,
    uses: 0,
    createdAt: now,
    expiresAt: now + 30 * 24 * 60 * 60 * 1000,
    createdBy: request.auth.uid,
    redeemedBy: {}
  });
  return { ok: true, code, reward: redeemReward, maxUses: 100, expiresAt: now + 30 * 24 * 60 * 60 * 1000 };
});

exports.redeemCode = onCall(async (request) => {
  if (!request.auth) throw new HttpsError("unauthenticated", "Login terlebih dahulu.");
  const code = String(request.data && request.data.code || "").trim().toUpperCase();
  if (!/^BN-[A-F0-9]{12}$/.test(code)) throw new HttpsError("invalid-argument", "Format kode tidak valid.");
  const uid = request.auth.uid;
  const key = crypto.createHash("sha256").update(code).digest("hex");
  const ref = db.ref("redeemCodes/" + key);
  let reward = 0;
  const result = await ref.transaction((entry) => {
    if (!entry || Date.now() > Number(entry.expiresAt || 0) ||
        Number(entry.uses || 0) >= Number(entry.maxUses || 0) ||
        (entry.redeemedBy && entry.redeemedBy[uid])) return;
    reward = Math.max(0, Math.min(100000, Number(entry.reward || 0)));
    entry.uses = Number(entry.uses || 0) + 1;
    entry.redeemedBy = entry.redeemedBy || {};
    entry.redeemedBy[uid] = Date.now();
    return entry;
  }, undefined, false);
  if (!result.committed || reward <= 0) {
    throw new HttpsError("failed-precondition", "Kode tidak valid, kedaluwarsa, habis, atau sudah kamu gunakan.");
  }
  const playerRef = db.ref("players/" + uid);
  try {
    await playerRef.child("redeemCredits").transaction((current) => Math.max(0, Number(current || 0)) + reward);
  } catch (error) {
    await ref.child("redeemedBy/" + uid).remove();
    await ref.child("uses").transaction((n) => Math.max(0, Number(n || 1) - 1));
    throw new HttpsError("internal", "Hadiah gagal disimpan. Coba lagi.");
  }
  return { ok: true, reward, message: "Redeem berhasil! +" + reward + " Black Credits." };
});
