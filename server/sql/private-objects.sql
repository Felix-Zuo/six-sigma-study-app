-- Run once as the owner of the dedicated FLY view database. The runtime uses
-- a server-side role. No public schema, Data API role or user grant is needed.
CREATE SCHEMA IF NOT EXISTS fly_view_private;
REVOKE ALL ON SCHEMA fly_view_private FROM PUBLIC;

CREATE TABLE IF NOT EXISTS fly_view_private.objects (
  pathname text COLLATE "C" PRIMARY KEY,
  value jsonb NOT NULL,
  version bigint NOT NULL DEFAULT 1 CHECK (version > 0)
);
REVOKE ALL ON TABLE fly_view_private.objects FROM PUBLIC;

-- JSON null marks an object present in the previous inventory whose content is
-- unknown. It remains occupied until an operator recovers its authentic value.
CREATE INDEX IF NOT EXISTS objects_unrecovered
  ON fly_view_private.objects (pathname) WHERE value = 'null'::jsonb;
