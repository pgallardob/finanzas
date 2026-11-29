import type { Database, Row } from '../scr/config/database.js';

export const REVIEW_MARKER = '[DATOS DE PRUEBA - REVISION]';
export const REVIEW_OWNERS = [
  { rut: 'PRUEBA-PROP-001', full_name: 'prueba1 apellido1', email: 'prueba1@example.invalid' },
  { rut: 'PRUEBA-PROP-002', full_name: 'prueba2 apellido2', email: 'prueba2@example.invalid' }
];
export const REVIEW_UNITS = [
  { unit_number: 'PRUEBA-U01', owner_rut: 'PRUEBA-PROP-001', occupancy_status: 'owner_occupied', commercial_status: 'not_listed' },
  { unit_number: 'PRUEBA-U02', owner_rut: 'PRUEBA-PROP-002', occupancy_status: 'vacant', commercial_status: 'for_rent' },
  { unit_number: 'PRUEBA-U03', owner_rut: 'PRUEBA-PROP-002', occupancy_status: 'rented', commercial_status: 'for_sale' }
];
export const REVIEW_TENANT = { rut: 'PRUEBA-ARR-003', full_name: 'prueba3 apellido3', email: 'prueba3@example.invalid', property_number: 'PRUEBA-U03' };

function requireFixture(row: Row, expected: Row, label: string) {
  if (!Object.entries(expected).every(([key, value]) => row[key] === value)) {
    throw new Error(`Review fixture conflict: ${label}. Existing records were not overwritten.`);
  }
}

export async function previewReviewData(database: Database) {
  const [migration] = await database.query('SELECT max(version) AS version FROM schema_migrations');
  if (![4, 5].includes(migration?.version)) throw new Error('Review fixtures require the installed schema version 4 or 5');
  const [existing] = await database.query(`SELECT
    (SELECT count(*)::integer FROM owners WHERE rut = ANY($1::text[])) AS owners,
    (SELECT count(*)::integer FROM properties p WHERE lower(btrim(unit_number)) = ANY($2::text[])${migration.version >= 5 ? " OR EXISTS(SELECT 1 FROM review_fixture_units r WHERE r.property_id=p.id AND r.fixture_key IN ('review-unit-1','review-unit-2','review-unit-3'))" : ''}) AS units,
    (SELECT count(*)::integer FROM tenants WHERE rut = $3) AS tenants`,
  [REVIEW_OWNERS.map(owner => owner.rut), REVIEW_UNITS.map(unit => unit.unit_number.toLowerCase()), REVIEW_TENANT.rut]);
  const registered = migration.version >= 5 ? await database.query(`SELECT p.unit_number,p.owner_rut,r.fixture_key FROM properties p
    JOIN review_fixture_units r ON r.property_id=p.id WHERE r.fixture_key IN ('review-unit-1','review-unit-2','review-unit-3') ORDER BY r.fixture_key`) : [];
  return { schemaVersion: migration.version, existingReservedRecords: existing,
    owners: REVIEW_OWNERS.map(owner => ({ ...owner, units: registered.some(unit => unit.owner_rut === owner.rut)
      ? registered.filter(unit => unit.owner_rut === owner.rut).map(unit => unit.unit_number)
      : REVIEW_UNITS.filter(unit => unit.owner_rut === owner.rut).map(unit => unit.unit_number) })),
    tenant: { ...REVIEW_TENANT, property_number: registered.find(unit => unit.fixture_key === 'review-unit-3')?.unit_number || REVIEW_TENANT.property_number } };
}

export async function seedReviewData(database: Database) {
  return database.transaction(async client => {
    const [migration] = await client.query('SELECT max(version) AS version FROM schema_migrations');
    if (![4, 5].includes(migration?.version)) throw new Error('Review fixtures require the installed schema version 4 or 5');
    const created = { owners: 0, units: 0, tenants: 0, occupancies: 0 };
    for (const fixture of REVIEW_OWNERS) {
      const expected = { ...fixture, address: `${REVIEW_MARKER} Registro ficticio para revisar la aplicación.`, active: true, deleted_at: null };
      const [existing] = await client.query('SELECT * FROM owners WHERE rut = $1 FOR UPDATE', [fixture.rut]);
      if (existing) requireFixture(existing, expected, fixture.rut);
      else {
        await client.query('INSERT INTO owners(rut,full_name,email,address) VALUES ($1,$2,$3,$4)', [fixture.rut, fixture.full_name, fixture.email, expected.address]);
        created.owners++;
      }
    }
    const units: Row[] = [];
    for (const [index, fixture] of REVIEW_UNITS.entries()) {
      const fixtureKey = `review-unit-${index + 1}`;
      const identified = migration.version >= 5 ? await client.query('SELECT p.* FROM properties p JOIN review_fixture_units r ON r.property_id=p.id WHERE r.fixture_key=$1 FOR UPDATE OF p', [fixtureKey]) : [];
      const existing = identified.length ? identified : await client.query('SELECT * FROM properties WHERE lower(btrim(unit_number)) = lower(btrim($1)) ORDER BY id FOR UPDATE', [fixture.unit_number]);
      if (existing.length > 1) throw new Error(`Review fixture conflict: ${fixture.unit_number}. Multiple existing identifiers were preserved.`);
      if (existing.length) {
        requireFixture(existing[0], { ...fixture, ...(identified.length ? { unit_number: existing[0].unit_number } : {}), active: true, deleted_at: null }, fixture.unit_number);
        units.push(existing[0]);
      } else {
        if (migration.version >= 5 && (await client.query('SELECT id FROM communities WHERE is_current')).length) throw new Error('Review fixture conflict: configured catalog cannot be expanded by seeding.');
        const [unit] = await client.query(`INSERT INTO properties(unit_number,owner_rut,occupancy_status,commercial_status)
          VALUES ($1,$2,$3,$4) RETURNING *`, [fixture.unit_number, fixture.owner_rut, fixture.occupancy_status, fixture.commercial_status]);
        units.push(unit); created.units++;
      }
      if (migration.version >= 5) await client.query('INSERT INTO review_fixture_units(property_id,fixture_key) VALUES ($1,$2) ON CONFLICT DO NOTHING', [units.at(-1)!.id, fixtureKey]);
    }
    for (const owner of REVIEW_OWNERS) {
      const [count] = await client.query('SELECT count(*)::integer AS count FROM properties WHERE owner_rut = $1 AND deleted_at IS NULL', [owner.rut]);
      const expected = REVIEW_UNITS.filter(unit => unit.owner_rut === owner.rut).length;
      if (count.count !== expected) throw new Error(`Review fixture conflict: ${owner.rut}. Additional unit relationships were preserved.`);
    }
    const rented = units[2];
    const [tenant] = await client.query('SELECT * FROM tenants WHERE rut = $1 FOR UPDATE', [REVIEW_TENANT.rut]);
    if (tenant) requireFixture(tenant, { ...REVIEW_TENANT, property_number: rented.unit_number, family_group: 1, status: 'arrendada', active: true, deleted_at: null }, REVIEW_TENANT.rut);
    else {
      await client.query(`INSERT INTO tenants(rut,full_name,email,property_number,status) VALUES ($1,$2,$3,$4,'arrendada')`,
        [REVIEW_TENANT.rut, REVIEW_TENANT.full_name, REVIEW_TENANT.email, rented.unit_number]);
      created.tenants++;
    }
    const occupancy = await client.query('SELECT * FROM tenant_history WHERE property_id = $1 ORDER BY created_at, id FOR UPDATE', [rented.id]);
    if (occupancy.length > 1) throw new Error('Review fixture conflict: occupancy history was preserved.');
    if (occupancy.length) requireFixture(occupancy[0], { tenant_rut: REVIEW_TENANT.rut, active: true, end_date: null }, REVIEW_TENANT.property_number);
    else {
      await client.query('INSERT INTO tenant_history(property_id,tenant_rut,start_date) VALUES ($1,$2,current_date)', [rented.id, REVIEW_TENANT.rut]);
      created.occupancies++;
    }
    return { marker: REVIEW_MARKER, created,
      owners: REVIEW_OWNERS.map(owner => ({ rut: owner.rut, full_name: owner.full_name, units: units.filter(unit => unit.owner_rut === owner.rut).map(unit => ({ id: unit.id, unit_number: unit.unit_number })) })),
      tenant: { ...REVIEW_TENANT, property_number: rented.unit_number, property_id: rented.id } };
  });
}
