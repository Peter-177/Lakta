// @vitest-environment node
// AI-authored (Claude Code) under a scoped Constitution Principle I exception.
import fs from 'fs';
import os from 'os';
import path from 'path';
import { DateTime } from 'luxon';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const STUDIO_ID = '00000000-0000-0000-0000-000000000001';

let root: string;
let dataDir: string;
let dbFile: string;

// json-store resolves its paths from process.cwd() at import time, so each test
// points cwd at its own temp folder and imports the module again. The real
// data/db.json is never touched.
async function loadStore() {
  return import('@/lib/db/json-store');
}

function seed(content: string) {
  fs.mkdirSync(dataDir, { recursive: true });
  fs.writeFileSync(dbFile, content, 'utf-8');
}

function validDb() {
  return {
    studios: [
      {
        id: STUDIO_ID,
        name: 'Real Studio',
        timezone: 'Africa/Cairo',
        instapay_destination: 'real@instapay',
        instapay_account_holder: 'Real Holder',
        instapay_mobile: '+200000000001',
      },
    ],
    studio_schedules: [],
    bookings: [],
    notification_logs: [],
  };
}

const onDisk = () => fs.readFileSync(dbFile, 'utf-8');
const leftovers = () => fs.readdirSync(dataDir).filter((name) => name.endsWith('.tmp'));

function systemError(code: string) {
  return Object.assign(new Error(code), { code });
}

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'json-store-'));
  dataDir = path.join(root, 'data');
  dbFile = path.join(dataDir, 'db.json');
  vi.spyOn(process, 'cwd').mockReturnValue(root);
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.resetModules();
});

afterEach(() => {
  vi.restoreAllMocks();
  fs.rmSync(root, { recursive: true, force: true });
});

describe('readDb', () => {
  it('creates the initial database when the file does not exist', async () => {
    const { readDb } = await loadStore();

    expect(readDb().bookings).toEqual([]);
    expect(JSON.parse(onDisk()).studios).toHaveLength(1);
  });

  it.each([
    ['broken JSON', '{"bookings": [,]}'],
    ['a half-written file', JSON.stringify(validDb()).slice(0, 40)],
    ['an empty file', ''],
    ['null', 'null'],
    ['an object without the tables', '{}'],
    ['a table that is not a list', JSON.stringify({ ...validDb(), bookings: {} })],
  ])('throws on %s and leaves the file as it was', async (_label, content) => {
    seed(content);
    const { readDb } = await loadStore();

    expect(() => readDb()).toThrow(/db\.json/);
    expect(onDisk()).toBe(content);
  });

  it('throws when the file cannot be read', async () => {
    fs.mkdirSync(dbFile, { recursive: true }); // a folder where the file should be
    const { readDb } = await loadStore();

    expect(() => readDb()).toThrow(/db\.json/);
  });

  it('does not overwrite an existing file when the existence check is wrong', async () => {
    seed(JSON.stringify(validDb()));
    const realExists = fs.existsSync;
    vi.spyOn(fs, 'existsSync').mockImplementation((p) => (p === dbFile ? false : realExists(p)));
    const { readDb } = await loadStore();

    expect(readDb().studios[0]!.instapay_destination).toBe('real@instapay');
  });

  it('accepts a file saved with a byte order mark', async () => {
    seed('﻿' + JSON.stringify(validDb()));
    const { readDb } = await loadStore();

    expect(readDb().studios[0]!.name).toBe('Real Studio');
  });
});

describe('a booking operation on a damaged database', () => {
  it('fails and does not replace the file', async () => {
    const damaged = JSON.stringify(validDb()).slice(0, -5);
    seed(damaged);
    const { callBookingFunction } = await import('@/lib/booking/rpc');
    const { generateHourSlots } = await import('@/lib/slots/generate-day-slots');
    // A booking that would be accepted, so the old code reached its write step.
    let day = DateTime.now().setZone('Africa/Cairo').plus({ days: 3 });
    if (day.weekday === 5) day = day.plus({ days: 1 });
    const hours = generateHourSlots({
      operatingDayDate: day.toISODate()!,
      studioTimezone: 'Africa/Cairo',
    }).slice(0, 2);

    await expect(
      callBookingFunction('booking_create', {
        p_studio_id: STUDIO_ID,
        p_customer_id: 'customer-1',
        p_customer_name: 'Customer',
        p_customer_phone: '+200000000002',
        p_hour_starts: hours.map((slot) => slot.startUtc),
      }),
    ).rejects.toThrow(/db\.json/);
    expect(onDisk()).toBe(damaged);
  });
});

describe('writeDb', () => {
  it('saves the data and leaves no temporary file', async () => {
    seed(JSON.stringify(validDb()));
    const { readDb, writeDb } = await loadStore();

    const db = readDb();
    db.studios[0]!.name = 'Renamed';
    writeDb(db);

    expect(JSON.parse(onDisk()).studios[0].name).toBe('Renamed');
    expect(leftovers()).toEqual([]);
  });

  it('keeps the old file when writing stops half way', async () => {
    const before = JSON.stringify(validDb());
    seed(before);
    const { readDb, writeDb } = await loadStore();
    const db = readDb();
    const realWrite = fs.writeFileSync;
    vi.spyOn(fs, 'writeFileSync').mockImplementation((target) => {
      realWrite(target, '{"studios": [');
      throw systemError('ENOSPC');
    });

    expect(() => writeDb(db)).toThrow('ENOSPC');
    expect(onDisk()).toBe(before);
    expect(leftovers()).toEqual([]);
  });

  it('keeps the old file when the replace step fails', async () => {
    const before = JSON.stringify(validDb());
    seed(before);
    const { readDb, writeDb } = await loadStore();
    const db = readDb();
    vi.spyOn(fs, 'renameSync').mockImplementation(() => {
      throw systemError('EPERM');
    });

    expect(() => writeDb(db)).toThrow('EPERM');
    expect(onDisk()).toBe(before);
    expect(leftovers()).toEqual([]);
  });

  it('retries when Windows briefly locks the file', async () => {
    seed(JSON.stringify(validDb()));
    const { readDb, writeDb } = await loadStore();
    const db = readDb();
    db.studios[0]!.name = 'Renamed';
    const rename = vi.spyOn(fs, 'renameSync').mockImplementationOnce(() => {
      throw systemError('EBUSY');
    });

    writeDb(db);

    expect(rename).toHaveBeenCalledTimes(2);
    expect(JSON.parse(onDisk()).studios[0].name).toBe('Renamed');
  });
});
