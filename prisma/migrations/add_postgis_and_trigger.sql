-- Enable PostGIS extension
CREATE EXTENSION IF NOT EXISTS postgis;

-- Add geom point column to Location table
ALTER TABLE "Location" ADD COLUMN IF NOT EXISTS geom geometry(Point, 4326);

-- Create spatial index using GIST
CREATE INDEX IF NOT EXISTS "Location_geom_idx" ON "Location" USING GIST (geom);

-- Create function to update geom automatically
CREATE OR REPLACE FUNCTION update_location_geom()
RETURNS TRIGGER AS $$
BEGIN
  IF NEW.longitude IS NOT NULL AND NEW.latitude IS NOT NULL THEN
    NEW.geom := ST_SetSRID(ST_MakePoint(NEW.longitude, NEW.latitude), 4326);
  ELSE
    NEW.geom := NULL;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- Create trigger on Location insert/update
CREATE OR REPLACE TRIGGER location_geom_trigger
BEFORE INSERT OR UPDATE ON "Location"
FOR EACH ROW
EXECUTE FUNCTION update_location_geom();
