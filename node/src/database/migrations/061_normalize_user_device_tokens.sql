-- Ensure users.devicetoken is always a JSONB array of FCM tokens (multi-device).
-- Legacy rows may store a single JSON string instead of an array.

UPDATE users
SET devicetoken = CASE
  WHEN devicetoken IS NULL THEN '[]'::jsonb
  WHEN jsonb_typeof(devicetoken) = 'array' THEN devicetoken
  WHEN jsonb_typeof(devicetoken) = 'string'
    THEN jsonb_build_array(devicetoken #>> '{}')
  ELSE '[]'::jsonb
END;
