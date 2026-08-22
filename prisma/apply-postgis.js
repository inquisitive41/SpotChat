const { PrismaClient } = require('@prisma/client');

const prisma = new PrismaClient();

async function main() {
  console.log('Applying PostGIS database migrations sequentially...');

  // 1. Enable PostGIS extension
  console.log('1. Enabling PostGIS extension...');
  await prisma.$executeRawUnsafe(`CREATE EXTENSION IF NOT EXISTS postgis;`);

  // 2. Add geom point column to Location table
  console.log('2. Adding geom column to Location table...');
  await prisma.$executeRawUnsafe(`ALTER TABLE "Location" ADD COLUMN IF NOT EXISTS geom geometry(Point, 4326);`);

  // 3. Create spatial index using GIST
  console.log('3. Creating spatial GIST index on Location(geom)...');
  await prisma.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "Location_geom_idx" ON "Location" USING GIST (geom);`);

  // 4. Create function to update geom automatically
  console.log('4. Creating trigger function update_location_geom()...');
  await prisma.$executeRawUnsafe(`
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
  `);

  // 5. Create trigger on Location insert/update
  console.log('5. Creating trigger location_geom_trigger...');
  await prisma.$executeRawUnsafe(`
    CREATE OR REPLACE TRIGGER location_geom_trigger
    BEFORE INSERT OR UPDATE ON "Location"
    FOR EACH ROW
    EXECUTE FUNCTION update_location_geom();
  `);

  console.log('All PostGIS extensions, indexes, and triggers applied successfully!');
}

main()
  .catch((e) => {
    console.error('Error applying PostGIS migration:', e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
