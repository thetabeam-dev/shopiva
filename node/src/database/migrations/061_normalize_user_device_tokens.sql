-- Ensure users.devicetoken is always a JSONB array of FCM tokens (multi-device).
-- Legacy rows may store a plain FCM string or a JSON string/array in a varchar column.

CREATE OR REPLACE FUNCTION tmp_normalize_user_devicetoken(raw text)
RETURNS jsonb
LANGUAGE plpgsql
AS $$
DECLARE
  trimmed text;
  parsed jsonb;
BEGIN
  trimmed := btrim(COALESCE(raw, ''));
  IF trimmed = '' THEN
    RETURN '[]'::jsonb;
  END IF;

  BEGIN
    parsed := trimmed::jsonb;
    IF jsonb_typeof(parsed) = 'array' THEN
      RETURN parsed;
    END IF;
    IF jsonb_typeof(parsed) = 'string' THEN
      RETURN jsonb_build_array(parsed #>> '{}');
    END IF;
    RETURN jsonb_build_array(trimmed);
  EXCEPTION
    WHEN others THEN
      RETURN jsonb_build_array(trimmed);
  END;
END;
$$;

DO $$
DECLARE
  col_type text;
BEGIN
  SELECT data_type
  INTO col_type
  FROM information_schema.columns
  WHERE table_schema = 'public'
    AND table_name = 'users'
    AND column_name = 'devicetoken';

  IF col_type IS NULL THEN
    RAISE NOTICE 'users.devicetoken does not exist; skipping';
  ELSIF col_type = 'jsonb' THEN
    UPDATE users
    SET devicetoken = tmp_normalize_user_devicetoken(devicetoken::text);
  ELSE
    ALTER TABLE users
      ALTER COLUMN devicetoken DROP DEFAULT;

    ALTER TABLE users
      ALTER COLUMN devicetoken TYPE jsonb
      USING tmp_normalize_user_devicetoken(devicetoken::text);

    ALTER TABLE users
      ALTER COLUMN devicetoken SET DEFAULT '[]'::jsonb;
  END IF;
END;
$$;

DROP FUNCTION IF EXISTS tmp_normalize_user_devicetoken(text);
