-- pingforce:allow-destructive reason=Removes only push notification addresses
-- of users with no active phone login, and older duplicates of one address.
-- No business data. The app registers its address again at every start.
--
-- Push addresses left behind by users who are no longer signed in on the phone.
-- The app registers its address again at every start, so nothing in use is lost.
DELETE FROM "device_tokens" t
WHERE NOT EXISTS (
  SELECT 1 FROM "sessions" s
  WHERE s."userId" = t."userId"
    AND s."platform" IS DISTINCT FROM 'WEB'
    AND s."revokedAt" IS NULL
    AND s."expiresAt" > NOW()
);

-- One phone, one user: keep the latest user of each address.
DELETE FROM "device_tokens" t
USING "device_tokens" newer
WHERE newer."fcmToken" = t."fcmToken"
  AND newer."id" <> t."id"
  AND (newer."lastSeenAt", newer."id") > (t."lastSeenAt", t."id");
